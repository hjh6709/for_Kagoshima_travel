import { defineConfig, devices } from "@playwright/test";

// Separate evidence suite: local preview, no production or live API.
const BASE_URL = "http://localhost:5173";

export default defineConfig({
  testDir: "./e2e/visual",
  testMatch: "**/*.spec.ts",
  outputDir: "test-results/ui-evidence",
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
    reducedMotion: "reduce",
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
    command: "npm run build && npm run preview -- --port 5173 --strictPort",
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      VITE_API_BASE_URL: "http://localhost:8080",
      VITE_GOOGLE_MAPS_BROWSER_KEY: "",
      VITE_GOOGLE_MAPS_MAP_ID: "",
    },
  },
});
