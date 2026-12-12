#!/usr/bin/env node
import { spawn, execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    headed: { type: "boolean" },
    voiceover: { type: "string" },
    "synthetic-narration": { type: "boolean" },
  },
});
if (positionals.length !== 1 || (values.voiceover && values["synthetic-narration"])) {
  throw new Error("Usage: node scripts/walkthrough/record.mjs <scene.json> [--out DIR] [--headed] [--voiceover WAV | --synthetic-narration]");
}
const scenePath = resolve(positionals[0]);
const scene = JSON.parse(await readFile(scenePath, "utf8"));
const { id, durationMs, viewport, steps, narration = [] } = scene;
if (scene.schemaVersion !== 1 || !/^[a-z0-9][a-z0-9-]*$/.test(id) || !Number.isInteger(durationMs) || durationMs <= 0
    || !viewport || !Number.isInteger(viewport.width) || viewport.width <= 0
    || !Number.isInteger(viewport.height) || viewport.height <= 0
    || !Array.isArray(steps) || steps.length === 0 || new Set(steps.map((step) => step.id)).size !== steps.length
    || steps.some((step, index) => !step.id || !Number.isInteger(step.atMs) || step.atMs < (steps[index - 1]?.atMs ?? 0)
      || step.atMs >= durationMs)
    || narration.some(({ startMs, endMs }, i) => !Number.isInteger(startMs) || !Number.isInteger(endMs)
      || startMs < (narration[i - 1]?.endMs ?? 0) || endMs <= startMs || endMs > durationMs)) {
  throw new Error("Invalid scene id, viewport, duration, step timing, or narration timing.");
}
const out = resolve(values.out ?? join(root, "out/walkthrough", id));
const python = process.env.WALKTHROUGH_PYTHON || "python3";
const ffmpeg = process.env.WALKTHROUGH_FFMPEG || "ffmpeg";
const playwright = process.env.WALKTHROUGH_PLAYWRIGHT;
const { chromium } = await import(playwright ? pathToFileURL(resolve(playwright)).href : "playwright");
await readFile(join(root, "frontend/dist/index.html"));
await mkdir(out, { recursive: true });

const workers = [];
const scratch = await mkdtemp(join(tmpdir(), "reonic-walkthrough-"));

async function localPort() {
  const server = createServer();
  await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok));
  const port = server.address().port;
  await new Promise((ok) => server.close(ok));
  return port;
}

function launch(command, args, env, cwd = root) {
  const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
  const worker = { child, logs: "", stopped: false };
  workers.push(worker);
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => { worker.logs = (worker.logs + chunk).slice(-6000); });
  }
  child.once("error", (error) => { worker.logs += error.message; worker.stopped = true; });
  child.once("exit", () => { worker.stopped = true; });
  return worker;
}

async function ready(url, worker) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (worker.stopped) throw new Error(`The local server stopped before ${url} was ready.\n${worker.logs}`);
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) }).catch(() => undefined);
    if (response?.ok) {
      await response.body?.cancel();
      return;
    }
    await sleep(100);
  }
  throw new Error(`The local server did not start at ${url}.\n${worker.logs}`);
}

function locate(scope, target) {
  if (!target) throw new Error("This action requires a target.");
  const parent = target.within ? locate(scope, target.within) : scope;
  const exact = target.exact ?? true;
  if (target.role) return parent.getByRole(target.role, { name: target.name, exact });
  if (target.label) return parent.getByLabel(target.label, { exact });
  if (target.text) return parent.getByText(target.text, { exact });
  if (target.selector) {
    const result = parent.locator(target.selector);
    return target.has ? result.filter({ has: locate(scope, target.has) }) : result;
  }
  throw new Error("Target needs role, label, text, or selector.");
}

function drawPointer({ hideLena }) {
  const style = document.createElement("style");
  style.textContent = `
    #walkthrough-pointer {position:fixed;inset:0 auto auto 0;z-index:2147483647;
      pointer-events:none;opacity:0;width:1px;height:1px;filter:drop-shadow(0 1px 2px #17223b66)}
    #walkthrough-pointer::before,#walkthrough-pointer::after {content:"";position:absolute;display:block}
    #walkthrough-pointer::before {width:23px;height:28px;background:#fff;
      clip-path:polygon(0 0,95% 66%,58% 69%,69% 94%,48% 100%,37% 76%,12% 94%)}
    #walkthrough-pointer::after {width:18px;height:22px;left:2px;top:3px;background:#202733;
      clip-path:polygon(0 0,93% 63%,51% 66%,65% 94%,48% 100%,32% 71%,10% 91%)}
    .walkthrough-tap {position:fixed;z-index:2147483646;pointer-events:none;width:24px;height:24px;
      margin:-12px;border:2px solid #156cf2;border-radius:50%;background:#5194ff38}
    ${hideLena ? 'button[aria-label="Ask Lena"],button[aria-label="Guide my visit"]{display:none!important}' : ""}
  `;
  const pointer = document.createElement("div");
  pointer.id = "walkthrough-pointer";
  pointer.setAttribute("aria-hidden", "true");
  document.addEventListener("DOMContentLoaded", () => document.body.append(style, pointer), { once: true });
  window.addEventListener("mousemove", ({ clientX: x, clientY: y }) => {
    pointer.style.opacity = "1";
    pointer.style.transform = `translate(${x}px,${y}px)`;
  });
  window.addEventListener("mousedown", ({ clientX: x, clientY: y }) => {
    const ring = document.createElement("div");
    ring.className = "walkthrough-tap";
    ring.style.left = `${x}px`;
    ring.style.top = `${y}px`;
    document.body.append(ring);
    ring.animate([{ transform: "scale(.65)", opacity: 1 }, { transform: "scale(1.7)", opacity: 0 }],
      { duration: 310, easing: "ease-out" }).finished.then(() => ring.remove());
  });
}

function actions(page, origin) {
  let position = { x: viewport.width - 30, y: 80 };
  return async (step) => {
    const target = step.target && locate(page, step.target);
    switch (step.action) {
      case "navigate": {
        const url = new URL(step.path, origin);
        if (url.origin !== origin) throw new Error("Scenes can only navigate inside the local app.");
        await page.goto(url.href, { waitUntil: "domcontentloaded" });
        return;
      }
      case "click":
      case "hover": {
        await target.scrollIntoViewIfNeeded();
        const box = await target.boundingBox();
        if (!box) throw new Error("The target has no visible hit area.");
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        for (let frame = 1; frame <= 8; frame += 1) {
          const progress = 1 - (1 - frame / 8) ** 2;
          await page.mouse.move(position.x + (x - position.x) * progress, position.y + (y - position.y) * progress);
          await sleep(14);
        }
        position = { x, y };
        if (step.action === "click") await target.click();
        return;
      }
      case "type":
        if (step.clear) await target.fill("");
        await target.pressSequentially(step.text, { delay: step.keyDelayMs ?? 72 });
        return;
      case "press":
        if (target) await target.press(step.key);
        else await page.keyboard.press(step.key);
        return;
      case "scroll":
        if (target) await target.scrollIntoViewIfNeeded();
        else await page.mouse.wheel(step.dx ?? 0, step.dy ?? 0);
        return;
      case "upload":
        await target.setInputFiles(step.files.map((file) => resolve(root, file)));
        return;
      case "expect":
        await target.waitFor({ state: step.state ?? "visible" });
        return;
      default:
        throw new Error(`Unsupported scene action: ${step.action}`);
    }
  };
}

async function prepare(current, path, act, ancestors = []) {
  if (ancestors.includes(path)) throw new Error(`Circular setupFrom reference at ${path}`);
  for (const dependency of current.setupFrom ?? []) {
    const dependencyPath = resolve(dirname(path), dependency);
    const previous = JSON.parse(await readFile(dependencyPath, "utf8"));
    await prepare(previous, dependencyPath, act, [...ancestors, path]);
    for (const step of previous.steps) await act(step);
  }
  for (const step of current.setup ?? []) await act(step);
}

function subtitleTime(ms) {
  const utc = new Date(ms).toISOString();
  return utc.slice(11, 23).replace(".", ",");
}

async function makeNarration() {
  const captionPath = join(out, `${id}.srt`);
  const textPath = join(out, "narration.txt");
  await writeFile(captionPath, narration.map(({ startMs, endMs, text }, i) =>
    `${i + 1}\n${subtitleTime(startMs)} --> ${subtitleTime(endMs)}\n${text}\n`).join("\n"));
  await writeFile(textPath, narration.map(({ text }) => text).join("\n") + "\n");
  if (values.voiceover) return { file: resolve(values.voiceover), delay: 0, tempo: 1 };
  if (!values["synthetic-narration"] || !narration.length) return null;
  const file = join(out, "scratch-voiceover.wav");
  const { stdout } = await run(python, [join(here, "narrate.py"), textPath, file]);
  const delay = narration[0].startMs;
  const tempo = Math.max(1, Number(stdout.trim()) / ((durationMs - delay - 120) / 1000));
  return { file, delay, tempo };
}

async function encode(frames, audio) {
  const fps = 30;
  const count = Math.round(durationMs * fps / 1000);
  const file = join(out, `${id}.mp4`);
  const ffmpegArgs = ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps), "-vcodec", "png", "-i", "-"];
  if (audio) ffmpegArgs.push("-i", audio.file, "-af", `atempo=${audio.tempo.toFixed(5)},adelay=${audio.delay}:all=1,apad`, "-c:a", "aac", "-b:a", "128k");
  ffmpegArgs.push("-c:v", "libx264", "-pix_fmt", "yuv420p",
    "-crf", "17", "-movflags", "+faststart", "-t", String(durationMs / 1000), file);
  const child = spawn(ffmpeg, ffmpegArgs, { stdio: ["pipe", "ignore", "pipe"] });
  let errors = "";
  child.stderr.setEncoding("utf8").on("data", (message) => { errors += message; });
  const done = new Promise((ok, fail) => {
    child.once("error", fail);
    child.once("close", (code) => code === 0 ? ok() : fail(new Error(`Video encode failed.\n${errors}`)));
  });
  function* atFrameRate() {
    let current = 0;
    for (let i = 0; i < count; i += 1) {
      const time = i * 1000 / fps;
      while (frames[current + 1]?.atMs <= time) current += 1;
      yield frames[current].image;
    }
  }
  await Promise.all([done, pipeline(Readable.from(atFrameRate()), child.stdin)]);
  return file;
}

let browser;
try {
  const audio = await makeNarration();
  const backend = await localPort();
  let frontend = await localPort();
  while (frontend === backend) frontend = await localPort();
  const backendUrl = `http://127.0.0.1:${backend}`;
  const origin = `http://127.0.0.1:${frontend}`;
  const env = {
    PATH: process.env.PATH,
    LANG: process.env.LANG || "C.UTF-8",
    PYTHON_DOTENV_DISABLED: "1",
    REONIC_PROJECT_STORE: join(scratch, "projects"),
    ELECTRICAL_OFFLINE: "1", ROOF_OFFLINE: "1", SORTER_OFFLINE: "1", SITE_GEO_OFFLINE: "1", VOICE_OFFLINE: "1",
    COPILOT_CACHE: "0",
  };
  const apiWorker = launch(python, ["-m", "uvicorn", "copilot.api.app:app", "--host", "127.0.0.1", "--port", String(backend)], env);
  const webWorker = launch(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(frontend), "--strictPort"],
    { ...env, API_TARGET: backendUrl }, join(root, "frontend"));
  await Promise.all([ready(`${backendUrl}/api/system-status`, apiWorker), ready(origin, webWorker)]);

  browser = await chromium.launch({ headless: !values.headed });
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  context.setDefaultTimeout(5000);
  await context.route("**/*", (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await context.addInitScript(drawPointer, { hideLena: scene.hideLena ?? false });
  const page = await context.newPage();
  const act = actions(page, origin);
  await prepare(scene, scenePath, act);
  const frames = [{ atMs: 0, image: await page.screenshot() }];
  const session = await context.newCDPSession(page);
  const events = [];
  const start = performance.now();
  session.on("Page.screencastFrame", ({ data, sessionId }) => {
    const atMs = performance.now() - start;
    if (atMs <= durationMs) frames.push({ atMs, image: Buffer.from(data, "base64") });
    void session.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
  });
  await session.send("Page.startScreencast", { format: "png", everyNthFrame: 1, maxWidth: viewport.width * 2, maxHeight: viewport.height * 2 });
  for (const step of steps) {
    await sleep(Math.max(0, step.atMs - (performance.now() - start)));
    const startedMs = Math.round(performance.now() - start);
    try { await act(step); } catch (error) { throw new Error(`Step ${step.id} failed.`, { cause: error }); }
    events.push({ ...step, startedMs, finishedMs: Math.round(performance.now() - start) });
  }
  if (performance.now() - start > durationMs) throw new Error("The actions exceeded the scene duration. Check action timing in the scene.");
  await sleep(Math.max(0, durationMs - (performance.now() - start)));
  await session.send("Page.stopScreencast");
  await page.screenshot({ path: join(out, "final-frame.png") });
  if (frames.length < 2) throw new Error("Chromium did not return any video frames.");
  await writeFile(join(out, "actions.json"), JSON.stringify({
    scene: relative(root, scenePath), videoStartSeconds: scene.videoStartSeconds, durationMs,
    viewport, narration, captureFrames: frames.length, actions: events,
  }, null, 2) + "\n");
  console.log(await encode(frames, audio));
} finally {
  await browser?.close();
  for (const worker of workers) {
    if (worker.stopped) continue;
    const stopped = new Promise((ok) => worker.child.once("close", ok));
    worker.child.kill();
    await stopped;
  }
  await rm(scratch, { recursive: true, force: true });
}
