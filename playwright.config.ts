import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

// Windows development machines may have Chrome installed without Playwright's
// separately downloaded Chromium binary. Keep the bundled browser elsewhere.
const chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const localBrowser = process.platform === "win32" && existsSync(chrome) ? chrome : undefined;

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL: "http://127.0.0.1:3100", trace: "retain-on-failure",
    ...(localBrowser ? { launchOptions: { executablePath: localBrowser } } : {}),
  },
  webServer: process.env.ZYRO_E2E_EXTERNAL_SERVER === "1" ? undefined : {
    // Launch Next directly so Playwright can stop the actual server process on Windows.
    command: "node ./node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3100 --webpack",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NEXT_DIST_DIR: ".next-e2e",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
    },
  },
});
