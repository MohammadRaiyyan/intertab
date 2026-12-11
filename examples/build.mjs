// Bundles every example into `.built/<name>/main.js`, each resolved against
// its own dependencies, so React 18 and 19 or Solid 1 and 2 sit side by side.
// An example with a `server.ts` also gets `.built/<name>/server/server.js`,
// which the test server calls to render the page before sending it.
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { build } from "vite";

const ROOT = import.meta.dirname;

// Development builds on purpose: React only double-invokes effects in
// StrictMode there, and that is the lifecycle these examples exist to stress.
process.env.NODE_ENV = "development";

const shared = {
  configFile: false,
  logLevel: "error",
  mode: "development",
  define: {
    "process.env.NODE_ENV": '"development"',
    __VUE_OPTIONS_API__: "true",
    __VUE_PROD_DEVTOOLS__: "false",
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "true",
  },
};

const entries = await readdir(ROOT, { withFileTypes: true });
// Examples with a build of their own, such as the Next.js one, have no `main.ts`.
const examples = entries
  .filter((entry) => entry.isDirectory() && existsSync(join(ROOT, entry.name, "main.ts")))
  .map((entry) => entry.name);

for (const name of examples) {
  const directory = join(ROOT, name);

  // oxlint-disable-next-line no-await-in-loop -- one build at a time keeps memory use flat
  await build({
    ...shared,
    root: directory,
    build: {
      outDir: join(ROOT, ".built", name),
      emptyOutDir: true,
      minify: false,
      target: "es2022",
      rolldownOptions: {
        input: join(directory, "main.ts"),
        output: { format: "es", entryFileNames: "main.js" },
      },
    },
  });

  if (existsSync(join(directory, "server.ts"))) {
    // oxlint-disable-next-line no-await-in-loop -- as above
    await build({
      ...shared,
      root: directory,
      ssr: { noExternal: true },
      build: {
        ssr: join(directory, "server.ts"),
        outDir: join(ROOT, ".built", name, "server"),
        emptyOutDir: true,
        minify: false,
        target: "es2022",
        rolldownOptions: { output: { format: "es", entryFileNames: "server.js" } },
      },
    });
  }

  console.log(`built ${name}`);
}
