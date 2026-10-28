import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const desktopDir = fileURLToPath(new URL("..", import.meta.url));

await build({
  entryPoints: [fileURLToPath(new URL("../../coordinator/src/main.ts", import.meta.url))],
  outfile: `${desktopDir}bundle/coordinator/coordinator.mjs`,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  logLevel: "info",
});
