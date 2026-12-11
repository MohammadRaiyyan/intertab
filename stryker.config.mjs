/** @type {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export default {
  testRunner: "vitest",
  // pnpm's strict node_modules hides plugins from Stryker's automatic discovery.
  plugins: ["@stryker-mutator/vitest-runner"],
  mutate: ["src/**/*.ts"],
  coverageAnalysis: "perTest",
  reporters: ["clear-text", "progress"],
  thresholds: { high: 100, low: 100, break: 100 },
  tempDirName: ".stryker-tmp",
  // Stryker rewrites tsconfig paths through the TypeScript 6 JavaScript API,
  // which TypeScript 7 does not ship. Nothing here points outside the sandbox,
  // so the files are left out of it and the rewrite never runs.
  ignorePatterns: ["tsconfig*.json", "dist", "coverage", "e2e", "examples"],
};
