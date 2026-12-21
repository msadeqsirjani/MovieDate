#!/usr/bin/env node
// Capture README screenshots from a running MovieDate server seeded with demo data.
//   node tests/stress/screenshots.mjs --base http://127.0.0.1:18100 --room <id> --password <pw> --out docs/screenshots
// Uses the Playwright package from frontend/node_modules and an installed Chrome.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";

const require = createRequire(
  new URL("../../frontend/package.json", import.meta.url),
);
const { chromium } = require("playwright");
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(" ")
    .split("--")
    .filter(Boolean)
    .map((part) => part.trim().split(" ")),
);
const base = args.base;
const room = args.room;
const password = args.password;
const out = args.out ?? "docs/screenshots";
mkdirSync(out, { recursive: true });

const devices = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  tablet: {
    viewport: { width: 820, height: 1180 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  },
  mobile: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  },
};

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--autoplay-policy=no-user-gesture-required"],
});
async function session(device, name) {
  const context = await browser.newContext({
    ...devices[device],
    colorScheme: "dark",
  });
  const page = await context.newPage();
  await page.goto(base + "/");
  await page.evaluate(
    ([user, secret]) =>
      fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: user, password: secret }),
      }),
    [name, password],
  );
  return { context, page };
}
async function shot(page, name) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log("saved", name);
}

// The partner stays in the date so presence shows "Ready together".
const partner = await session("desktop", "Sam");
await partner.page.goto(`${base}/?p=1#room=${room}`);
await partner.page.getByRole("button", { name: "Leave this date" }).waitFor();

for (const device of ["desktop", "tablet", "mobile"]) {
  const { context, page } = await session(device, "Alex");
  await page.goto(`${base}/?h=${device}`);
  await page.getByRole("heading", { name: "Your dates" }).waitFor();
  await shot(page, `${device}-home`);

  await page.goto(`${base}/?r=${device}#room=${room}`);
  await page.getByRole("button", { name: "Leave this date" }).waitFor();
  await page.waitForTimeout(2500);
  await page.mouse.move(10, 10);
  await shot(page, `${device}-room`);

  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await shot(page, `${device}-chat`);
  await page.getByRole("button", { name: "Close date tools" }).click();

  await page.getByRole("button", { name: "Screening options" }).click();
  await page.getByRole("button", { name: "Date tools", exact: true }).click();
  await shot(page, `${device}-plan`);
  await page.getByRole("button", { name: "Close date tools" }).click();

  await page.getByRole("button", { name: "Library", exact: true }).click();
  await shot(page, `${device}-library`);
  await page.getByRole("button", { name: "Close library" }).click();

  await page.getByRole("button", { name: "Leave date" }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await shot(page, `${device}-settings`);
  await context.close();
}
await browser.close();
