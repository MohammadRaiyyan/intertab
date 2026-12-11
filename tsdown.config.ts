import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/leader.ts",
    "src/lock.ts",
    "src/request.ts",
    "src/shared.ts",
    "src/window.ts",
  ],
  format: "esm",
  platform: "browser",
  target: "es2022",
  dts: true,
  minify: true,
  // Minified code is unreadable in a debugger; the maps carry the sources.
  sourcemap: true,
  clean: true,
  // One output file per source file, so a consumer's bundler can drop whole
  // modules it does not import instead of analysing one merged chunk.
  unbundle: true,
});
