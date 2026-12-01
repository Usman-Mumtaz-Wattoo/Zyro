/** Offline-only rendering check of the generated example.invalid previews. */
import { chromium } from "@playwright/test";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const browserPath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
if (!existsSync(browserPath)) throw new Error("Local Chrome is unavailable; offline previews were not browser-tested.");
const root = join(dirname(fileURLToPath(import.meta.url)),"..","emails","previews");
const files = readdirSync(root).filter(name=>name.endsWith(".html"));
const browser = await chromium.launch({ executablePath: browserPath, headless: true, timeout: 15000 });
try {
  for (const width of [375, 800]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, deviceScaleFactor: 1 });
    for (const file of files) {
      await page.goto(pathToFileURL(join(root,file)).href, { waitUntil: "load" });
      const result = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        title: document.querySelector("h1")?.textContent,
        preview: document.body.dataset.localPreview,
      }));
      if (result.width > width || !result.title || result.preview !== "example-only") {
        throw new Error(`Offline preview layout failed for ${file} at width ${width}.`);
      }
      if (file === "recovery.html") await page.screenshot({ path: join(root,`recovery-${width}.png`), fullPage: true });
    }
    await page.close();
  }
  console.log(`OFFLINE_EMAIL_PREVIEWS_VERIFIED=${files.length} templates at 375px and 800px; no emails sent.`);
} finally {
  await browser.close();
}
