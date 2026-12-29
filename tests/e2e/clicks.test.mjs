// The clickable screenshots of the collection page, on recordings made up here,
// so this also runs where there is no Xcode.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { startCollection } from "../../skills/design-prototype/scripts/lib/server.mjs";
import { markChecked, writeJson } from "../../skills/design-prototype/scripts/lib/workspace.mjs";
import { makeWorkspace } from "../helpers.mjs";

const shots = process.env.PROTO_E2E_SHOTS;
const SIZE = /** @type {const} */ ([402, 874]);
/** @type {import("playwright-core").Browser} */
let browser;
before(async () => void (browser = await chromium.launch()));
after(() => browser.close());

/** Each set has its own layout, so a frame of one would miss in another. */
const TOP = { light: 200, dark: 200, large: 420 };
const COLOURS = { light: ["#f2f2f7", "#111"], dark: ["#000", "#eee"], large: ["#f2f2f7", "#111"] };

/** @param {import("node:test").TestContext} t */
async function start(t) {
  const ws = makeWorkspace(t, {
    name: "Plants", platform: "swiftui", system: "apple",
    pages: [{ id: "list", title: "Plants" }, { id: "plant", title: "Plant", states: [{ id: "watered", title: "Just watered" }] }],
    flow: [{ from: "list", to: "plant", action: "Tap a plant" }],
  });
  const drawing = await browser.newPage({ viewport: { width: SIZE[0], height: SIZE[1] } });
  /** @type {Record<string, unknown>} */
  const sets = {};
  for (const set of /** @type {const} */ (["light", "dark", "large"])) {
    const frame = [16, TOP[set], 370, 60];
    const tap = (/** @type {string} */ label, /** @type {number} */ to) => ({ kind: "tap", label, frame, to });
    const screens = [
      { image: "list", page: "list", keys: ["0"], actions: [tap("Monstera", 1)] },
      { image: "plant", page: "plant", keys: ["1"], actions: [{ kind: "swipe", label: "up", to: 2 }] },
      { image: "steps/002", page: "plant", keys: ["1+"], actions: [tap("Water", 3)] },
      { image: "plant--watered", page: "plant", state: "watered", keys: ["2"], actions: [] },
    ];
    for (const { image, actions } of screens) {
      const button = actions[0] && "frame" in actions[0] ? `<b style="position:absolute;left:16px;top:${TOP[set]}px;width:370px;height:60px;border-radius:12px;background:#1f6b4a;color:#fff;display:grid;place-content:center">${actions[0].label}</b>` : "";
      await drawing.setContent(`<body style="margin:0;font:24px sans-serif;background:${COLOURS[set][0]};color:${COLOURS[set][1]}"><h1 style="padding:60px 16px 0">${image}</h1>${button}`);
      const file = path.join(ws.dir, "demo/screens", set, `${image}.png`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await drawing.screenshot({ path: file });
    }
    sets[set] = { size: SIZE, screens };
  }
  await drawing.close();
  writeJson(path.join(ws.dir, "demo/screens/walk.json"), { sets });
  markChecked(ws, "demo");
  const server = await startCollection(ws);
  t.after(() => server.close());
  return { ws, url: server.url };
}

/** @param {import("node:test").TestContext} t @param {string} url */
async function open(t, url, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: "en-US", ...options });
  t.after(() => page.close());
  page.setDefaultTimeout(10_000);
  /** @type {string[]} */
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  t.after(() => assert.deepEqual(problems, []));
  await page.goto(`${url}#/p/demo`);
  await page.locator(".phone img").waitFor();
  return page;
}

const shoot = async (/** @type {import("playwright-core").Page} */ page, /** @type {string} */ name) => {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name} overflows`);
  if (shots) await page.screenshot({ path: path.join(shots, `clicks-${name}.png`), fullPage: true });
};

test("the walk can be clicked through, and comments follow the screen", async (t) => {
  const { ws, url } = await start(t);
  const page = await open(t, url);
  const image = async (/** @type {string} */ part) => page.waitForFunction((text) => document.querySelector(".phone img")?.getAttribute("src")?.includes(text), part);
  const target = () => page.getByLabel("Comment on").evaluate((/** @type {HTMLSelectElement} */ select) => select.selectedOptions[0].text);

  // A click beside every control shows where it would have worked.
  await image("light/list.png");
  const lit = () => page.locator(".spot").evaluate((node) => node.getAnimations().length > 0);
  assert.equal(await lit(), false);
  await page.locator(".phone").click({ position: { x: 20, y: 20 } });
  assert.equal(await lit(), true);
  await page.getByRole("button", { name: "Show where to click" }).click();
  await shoot(page, "hints");
  await page.getByRole("button", { name: "Hide where to click" }).click();

  // The spot lies on the drawn control.
  const box = async (/** @type {string} */ selector) => /** @type {{ x: number, y: number, width: number, height: number }} */ (await page.locator(selector).boundingBox());
  const [spot, picture] = [await box(".spot"), await box(".phone img")];
  const scale = picture.width / SIZE[0];
  assert.ok(Math.abs(spot.y - picture.y - TOP.light * scale) < 2 && Math.abs(spot.height - 60 * scale) < 2, JSON.stringify({ spot, picture }));

  await page.mouse.click(picture.x + picture.width / 2, picture.y + (TOP.light + 30) * scale);
  await image("light/plant.png");
  await page.locator('.tabs [aria-pressed="true"]', { hasText: "Plant" }).waitFor();
  assert.equal(await target(), "Plant");

  // Another set shows the same moment with its own frames. Steps without a tap have a button.
  await page.getByRole("button", { name: "Continue: scroll down" }).click();
  await image("light/steps/002.png");
  await page.getByRole("button", { name: "Larger text" }).click();
  await image("large/steps/002.png");
  const large = await box(".spot");
  assert.ok(Math.abs(large.y - (await box(".phone img")).y - TOP.large * scale) < 2);
  await page.locator('.spot[title="Water"]').click();
  await image("large/plant--watered.png");
  assert.equal(await target(), "Plant: Just watered");
  await page.getByText("The walkthrough ends here").waitFor();
  await page.getByRole("button", { name: "Dark" }).click();
  await image("dark/plant--watered.png");
  await shoot(page, "dark");

  // The comment is about the state on show, also after looking elsewhere.
  await page.getByLabel("Comment", { exact: true }).fill("[Test data] Show the new moisture");
  await page.locator(".tabs").getByRole("button", { name: "Plants" }).click();
  await image("dark/list.png");
  assert.equal(await target(), "Plant: Just watered");
  await page.getByRole("button", { name: "Request changes" }).click();
  await page.locator(".badge.changes").waitFor();
  const { history } = JSON.parse(fs.readFileSync(path.join(ws.dir, "reviews/demo.json"), "utf8"));
  assert.deepEqual(history[0].comments, [{ page: "plant", state: "watered", text: "[Test data] Show the new moisture" }]);
  await page.locator(".history").getByText("Plant: Just watered").waitFor();
  await page.getByRole("link", { name: /All prototypes/ }).click();
  await page.locator(".card", { hasText: "iPhone, SwiftUI" }).waitFor();
  await shoot(page, "list");
});

test("it fits a phone, in Chinese too", async (t) => {
  const { url } = await start(t);
  for (const locale of ["en-US", "zh-CN"]) {
    const page = await open(t, url, { locale, viewport: { width: 390, height: 844 } });
    await page.locator(".spot").click();
    await page.locator(".next .go").waitFor();
    await shoot(page, `phone-${locale.slice(0, 2)}`);
  }
});
