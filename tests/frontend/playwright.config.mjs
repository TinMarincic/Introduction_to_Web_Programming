import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.FRONTEND_PORT || 5173);

export default defineConfig({
  testDir: "./specs",
  timeout: 45000,
  expect: { timeout: 8000 },
  fullyParallel: true,
  workers: 4,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: "chrome",
    headless: true,
    locale: "bs-BA",
    timezoneId: "Europe/Sarajevo",
    viewport: { width: 1280, height: 900 }
  },
  webServer: {
    command: `node server.mjs ${PORT} ${process.env.API_ORIGIN || "http://localhost:8000"}`,
    url: `http://127.0.0.1:${PORT}/index.html`,
    reuseExistingServer: true,
    timeout: 15000
  }
});
