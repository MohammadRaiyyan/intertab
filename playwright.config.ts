import { defineConfig, devices } from "@playwright/test";

const CI = Boolean(process.env.CI);
const ORIGIN = "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  ...(CI ? {} : { workers: 1 }),
  reporter: CI ? "github" : "list",
  use: { baseURL: ORIGIN },
  webServer: {
    command: "node e2e/server.mjs",
    url: ORIGIN,
    reuseExistingServer: !CI,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
