// Run from the repository root after pnpm build. Like pocketbase/tests/network_browser.cjs,
// this uses Playwright on Node's module path and an optional CHROME_BIN.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import next from "next";

const { chromium } = createRequire(import.meta.url)("playwright");
const boardingDate = "2023-12-31";

async function checkRide(browser, origin, viewport) {
  const context = await browser.newContext({ viewport, isMobile: viewport.width < 500, hasTouch: viewport.width < 500 });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const button = name => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  const nav = name => page.getByRole("link", { name, exact: true }).filter({ visible: true }).first().click();
  const form = page.locator("#ride-form");
  const save = async () => {
    await page.locator("button[form=ride-form]").click();
    await form.waitFor({ state: "hidden" });
  };
  const stats = page.getByRole("region", { name: "Private ride statistics" });
  const allTime = stats.getByTestId("time-total");
  try {
    await page.goto(origin);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.reload();
    await page.getByText(/Offline · You can keep logging/).waitFor();
    await page.getByRole("radio", { name: "Detailed", exact: true }).check();
    await button("Continue").click();
    await button("Create collection").click();
    await page.getByPlaceholder("My rides").fill("Overnight rides");
    await button("Create").click();
    await button("Log first ride").click();
    await form.getByLabel("Garage number").fill("1092");
    await form.getByLabel("Date", { exact: true }).fill(boardingDate);
    await form.getByLabel(/Boarding time/).fill("23:55:00");
    await form.getByLabel(/Exit time/).fill("00:10:00");
    const confirmation = form.getByRole("checkbox", { name: "Exit next day" });
    assert.equal(await confirmation.isChecked(), false);
    assert.equal(await form.locator(".ride-duration").count(), 0);
    await save();
    await nav("Stats");
    await stats.getByText(/1 ride has an earlier exit time/).waitFor();
    assert.match(await allTime.innerText(), /0 of 1 timed/);

    await nav("Logbook");
    await page.locator(".entry-list .history-row").filter({ hasText: "1092" }).click();
    await confirmation.check();
    await form.getByText("Duration · 15m", { exact: true }).waitFor();
    await save();
    await page.reload();
    await nav("Stats");
    await stats.getByText(/#1092 · 2023-12-31/).waitFor();
    assert.match(await allTime.innerText(), /15m\s+Time on board\s+1 of 1 timed/);
    assert.deepEqual(await page.pageErrors(), []);
    console.log(`Passed offline overnight ride at ${viewport.width}×${viewport.height}`);
  } finally {
    await context.close();
  }
}

// Serve the production shell on a free loopback port with all backend requests disabled.
process.env.NEXT_TELEMETRY_DISABLED = "1";
const app = next({ dev: false });
await app.prepare();
const handle = app.getRequestHandler();
const server = createServer((req, res) => {
  if (req.url.startsWith("/api/")) return res.writeHead(503).end();
  return handle(req, res);
});
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      await checkRide(browser, origin, viewport);
    }
  } finally {
    await browser.close();
  }
} finally {
  server.close();
  await app.close();
}
