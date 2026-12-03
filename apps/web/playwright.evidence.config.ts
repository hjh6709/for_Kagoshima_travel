import { defineConfig, devices } from "@playwright/test";

// Separate evidence suite: local preview, no production or live API.
const HOST = "127.0.0.1";
const PORT = 4174;
const BASE_URL = `http://${HOST}:${PORT}`;
const BUILD_DIR = "node_modules/.cache/ui-evidence-build";

export default defineConfig({
  testDir: "./e2e/visual",
  testMatch: "**/*.spec.ts",
  outputDir: "ui-evidence-results",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  reporter: "list",
  use: {
    baseURL: BASE_URL,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    colorScheme: "light",
    contextOptions: { reducedMotion: "reduce" },
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium-mobile-375",
      use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 } },
    },
    {
      name: "chromium-desktop-1280",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } },
    },
  ],
  webServer: {
    command: `npm run build -- --outDir ${BUILD_DIR} && npm run preview -- --outDir ${BUILD_DIR} --host ${HOST} --port ${PORT} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      VITE_API_BASE_URL: "http://127.0.0.1:9",
      VITE_GOOGLE_MAPS_BROWSER_KEY: "",
      VITE_GOOGLE_MAPS_MAP_ID: "",
    },
  },
});
