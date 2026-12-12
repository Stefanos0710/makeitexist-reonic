import { randomBytes } from "node:crypto";
import { isIPv4, type AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import type { Plugin, ViteDevServer } from "vite";

const endpoint = "/__phone_pair";
const cookieName = "reonic_phone_pair";
const qrLifetime = 10 * 60_000;
const sessionLifetime = 8 * 60 * 60_000;

type Pair = {
  token: string;
  expiresAt: number;
  route: string;
  address: string;
  session?: string;
};

function privateIPv4(address: string) {
  return isIPv4(address) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address);
}

function wifiFirst(name: string) {
  return /wi[- ]?fi|wlan/i.test(name) ? 0 : /virtual|vethernet|hyper-v|wsl|vpn/i.test(name) ? 2 : 1;
}

function localNetworks() {
  return Object.entries(networkInterfaces())
    .sort(([a], [b]) => wifiFirst(a) - wifiFirst(b))
    .flatMap(([name, addresses]) => (addresses ?? [])
      .filter(({ address, internal }) => !internal && privateIPv4(address))
      .map(({ address }) => ({
        name,
        address,
        usb: /iphone|apple mobile device|usb tether|rndis/i.test(name) || address.startsWith("172.20.10."),
      })));
}

function secret() {
  return randomBytes(24).toString("base64url");
}

export function phonePairing(): Plugin {
  function setup({ middlewares, httpServer }: Pick<ViteDevServer, "middlewares" | "httpServer">) {
    let pair: Pair | undefined;

    middlewares.use((req, res, next) => {
      const host = req.headers.host ?? "";
      const remote = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
      const destination = (req.socket.localAddress ?? "").replace(/^::ffff:/, "");
      const local = (remote.startsWith("127.") || remote === "::1")
        && /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
      const url = new URL(req.url ?? "/", "http://localhost");
      if (pair && pair.expiresAt <= Date.now()) pair = undefined;

      const json = (status: number, body: object) => {
        res.writeHead(status, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify(body));
      };

      const accessPage = (status: number, message: string, canConnect = false) => {
        res.writeHead(status, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        });
        const action = canConnect
          ? '<form method="post"><button style="min-height:44px;padding:0 1rem;border:0;border-radius:12px;background:#1a69e8;color:white;font:inherit;font-weight:600">Connect</button></form>'
          : "";
        res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pair phone</title><main style="max-width:26rem;margin:4rem auto;padding:1rem;font:1rem system-ui"><h1>Pair phone</h1><p>${message}</p>${action}</main></html>`);
      };

      if (url.pathname === `${endpoint}/connect` && (req.method === "GET" || req.method === "POST")) {
        if (!privateIPv4(remote) || !pair || pair.address !== destination || pair.session || url.searchParams.get("token") !== pair.token) {
          return accessPage(403, "This code is expired or has already been used. Open Pair phone on your computer for a new code.");
        }
        if (req.method === "GET") return accessPage(200, "Open Site Visit Copilot on this phone.", true);
        pair.session = secret();
        pair.expiresAt = Date.now() + sessionLifetime;
        res.writeHead(303, {
          Location: `/?phone-preview-content=1${pair.route}`,
          "Set-Cookie": `${cookieName}=${pair.session}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionLifetime / 1000}`,
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        });
        return res.end();
      }

      if (url.pathname === endpoint) {
        if (!local || (req.headers.origin && req.headers.origin !== `http://${host}`)) {
          return json(403, { message: "Manage pairing from the desktop running the app." });
        }
        const networks = localNetworks();
        if (req.method === "DELETE") pair = undefined;
        if (pair && !networks.some(({ address }) => address === pair?.address)) pair = undefined;
        if (pair?.session) return json(200, { state: "connected", networks });
        const requestedAddress = url.searchParams.get("address");
        if (req.method === "POST" && (!pair || (requestedAddress && requestedAddress !== pair.address))) {
          const network = requestedAddress
            ? networks.find(({ address }) => address === requestedAddress)
            : networks[0];
          if (!network) return json(409, { message: "That network is unavailable. Check your Wi-Fi or USB cable and try again.", networks });
          const requestedRoute = url.searchParams.get("visit") ?? "";
          const route = /^#\/visit\/[a-f0-9]+(?:\/[a-z_]+)?$/.test(requestedRoute) ? requestedRoute : "";
          pair = { token: secret(), expiresAt: Date.now() + qrLifetime, route, address: network.address };
        }
        if (!pair) return json(200, { state: "idle", networks });
        const port = (httpServer?.address() as AddressInfo | null)?.port;
        if (!port) return json(503, { message: "The local network address is unavailable. Try again.", networks });
        return json(200, {
          state: "waiting",
          networks,
          address: pair.address,
          url: `http://${pair.address}:${port}${endpoint}/connect?token=${pair.token}`,
        });
      }

      const session = pair?.session;
      const paired = session && pair?.address === destination && privateIPv4(remote)
        && req.headers.cookie?.split(";").some((cookie) => cookie.trim() === `${cookieName}=${session}`);
      if (local || paired) return next();
      return accessPage(403, "Scan the QR code from Pair phone on the computer running Site Visit Copilot.");
    });
  }

  return { name: "reonic-phone-pairing", configureServer: setup, configurePreviewServer: setup };
}
