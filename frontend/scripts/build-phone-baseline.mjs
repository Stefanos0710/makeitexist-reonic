import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const revision = "8e436fb";
const repo = fileURLToPath(new URL("../../", import.meta.url));
const frontend = fileURLToPath(new URL("../", import.meta.url));
const cache = join(frontend, "node_modules", ".cache", `phone-before-${revision}`);
const archive = join(cache, "source.tar");
const source = join(cache, "frontend");
const output = join(frontend, "public", "phone-before");

mkdirSync(cache, { recursive: true });
execFileSync("git", ["-c", `safe.directory=${repo.replaceAll("\\", "/").replace(/\/$/, "")}`,
  "archive", "--format=tar", "--output", archive, revision, "frontend/index.html", "frontend/src"], { cwd: repo });
execFileSync("tar", ["-xf", archive, "-C", cache]);

await build({
  configFile: false,
  root: source,
  publicDir: false,
  base: "/phone-before/",
  plugins: [
    {
      name: "baseline-tailwind-sources",
      enforce: "pre",
      transform(css, id) {
        if (id.replaceAll("\\", "/").endsWith("/src/index.css")) return `${css}\n@source "./";`;
      },
    },
    react(),
    tailwindcss(),
  ],
  build: { outDir: output, emptyOutDir: false },
});

writeFileSync(join(output, "revision.json"), JSON.stringify({ revision }));
