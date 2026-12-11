import { defineConfig, devices } from "@playwright/test";

// The Next.js example has a server of its own, so it gets a config of its own.
const CI = Boolean(process.env.CI);
const ORIGIN = "http://127.0.0.1:4174";

export default defineConfig({
  testDir: "e2e",
  testMatch: "next.spec.ts",
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: 1,
  reporter: CI ? "github" : "list",
  use: { baseURL: ORIGIN },
  webServer: {
    command: "pnpm --filter intertab-example-next-app run start",
    url: `${ORIGIN}/login`,
    reuseExistingServer: !CI,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
