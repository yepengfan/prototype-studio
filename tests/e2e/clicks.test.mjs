// The clickable screenshots of the collection page, on recordings made up here,
// so this also runs where there is no Xcode.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { readHistory } from "../../skills/design-prototype/scripts/lib/reviews.mjs";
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

/** How far a button ends from the right edge of the controls. */
const fromRight = (/** @type {import("playwright-core").Page} */ page, /** @type {string} */ name) =>
  page.getByRole("button", { name }).evaluate((node) => Math.round(/** @type {HTMLElement} */ (node.closest(".controls")).getBoundingClientRect().right - node.getBoundingClientRect().right));

test("the walk can be clicked through, and comments follow the screen", async (t) => {
  const { ws, url } = await start(t);
  const page = await open(t, url);
  const image = async (/** @type {string} */ part) => page.waitForFunction((text) => document.querySelector(".phone img")?.getAttribute("src")?.includes(text), part);
  const target = () => page.getByLabel("Comment on").evaluate((/** @type {HTMLSelectElement} */ select) => select.selectedOptions[0].text);

  // A click beside every control shows where it would have worked.
  await image("light/list.png");
  assert.equal(await fromRight(page, "Show where to click"), 0);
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

test("a Mac window has two sizes, marks that leave text readable, and an app to open", async (t) => {
  const ws = makeWorkspace(t, {
    name: "Ledger", platform: "swiftui-mac", system: "apple-mac",
    pages: [{ id: "list", title: "Entries" }, { id: "entry", title: "Entry" }], flow: [{ from: "list", to: "entry", action: "Click an entry" }],
  });
  const drawing = await browser.newPage();
  const sizes = /** @type {const} */ ({ small: [1012, 712], large: [1552, 1012] });
  /** @type {Record<string, unknown>} */
  const sets = {};
  for (const look of ["light", "dark"])
    for (const [size, [width, height]] of Object.entries(sizes)) {
      const frame = [width - 200, 100, 90, 18];
      for (const image of ["list", "entry", "steps/002"]) {
        await drawing.setViewportSize({ width, height });
        await drawing.setContent(`<body style="margin:56px;height:${height - 112}px;background:${look === "dark" ? "#222;color:#eee" : "#fff"};font:12px/18px sans-serif">${image}<b style="position:absolute;left:${frame[0]}px;top:${frame[1]}px;width:${frame[2]}px;background:#9cf5">Interviews</b>`);
        const file = path.join(ws.dir, `demo/screens/${look}-${size}/${image}.avif`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        await drawing.screenshot({ path: file, type: "png" });
      }
      sets[`${look}-${size}`] = { size: [width, height], screens: [
        { image: "list", page: "list", keys: ["0.0"], actions: [{ kind: "tap", label: "Interviews", frame, to: 1 }, { kind: "shortcut", label: "⌘N", to: 2 }] },
        { image: "entry", page: "entry", keys: ["0.1"], actions: [{ kind: "scroll", label: "down", to: 2 }, { kind: "rightClick", label: "Rent", to: 0 }] },
        { image: "steps/002", page: "entry", keys: ["0.2"], actions: [{ kind: "closeMenu", label: "", to: 0 }] },
      ] };
    }
  await drawing.close();
  writeJson(path.join(ws.dir, "demo/screens/walk.json"), { sets });
  markChecked(ws, "demo");
  let server = await startCollection(ws);
  t.after(() => server.close());

  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: "en-US" });
  t.after(() => page.close());
  page.setDefaultTimeout(10_000);
  const image = async (/** @type {string} */ part) => page.waitForFunction((text) => document.querySelector(".window img")?.getAttribute("src")?.includes(text), part);
  const press = (/** @type {string} */ name) => page.getByRole("button", { name }).click();
  await page.goto(server.url);
  await page.locator(".card", { hasText: "Mac, SwiftUI" }).locator(".cover.window img").waitFor();
  await page.locator(".card").click();
  await image("light-small/list.avif");
  await press("Show where to click");

  // The mark lies around the control: nothing is drawn over its text.
  const style = await page.locator(".spot").evaluate((node) => ({ background: getComputedStyle(node).backgroundColor, offset: parseFloat(getComputedStyle(node).outlineOffset), height: node.getBoundingClientRect().height, scale: /** @type {HTMLElement} */ (node.closest(".device")).offsetWidth / 1012 }));
  assert.equal(style.background, "rgba(0, 0, 0, 0)");
  assert.ok(style.offset > 0 && Math.abs(style.height - 18 * style.scale) < 1, JSON.stringify(style));
  await shoot(page, "window");

  await press("Large window");
  await image("light-large/list.avif");
  const width = () => page.locator(".device").evaluate((node) => node.getBoundingClientRect().width);
  const narrow = await width();
  await press("Wider");
  assert.ok((await width()) > narrow * 1.2);
  await shoot(page, "window-wide");
  await press("Less wide");
  await press("Dark");
  await image("dark-large/list.avif");
  await page.locator('.spot[aria-label="Click Interviews"]').click();
  await image("dark-large/entry.avif");
  for (const step of ["Continue: scroll down", "Continue: close the menu", "Continue: press ⌘N"]) await press(step);
  await image("dark-large/steps/002.avif");
  // Also on a screen without anything to click.
  assert.equal(await fromRight(page, "Open the app"), 0);

  // A comment keeps which of the four looks it is about.
  await page.getByLabel("Comment", { exact: true }).fill("Too dark");
  await press("Request changes");
  await page.getByText("Entry (Dark, Large window)").waitFor();
  assert.deepEqual(readHistory(ws, "demo").flatMap((e) => (e.type === "review" ? e.comments : [])), [{ page: "entry", set: "dark-large", text: "Too dark" }]);

  // The page keeps working after the server was started again with a new token.
  const { port } = server;
  await server.close();
  server = await startCollection(ws, port);
  const button = page.getByRole("button", { name: "Open the app" });
  if (process.platform === "darwin") {
    await button.click();
    await page.getByText("The app is not on this Mac yet").waitFor();
  } else {
    assert.equal(await button.isDisabled(), true);
    await page.getByText("This app opens only on a Mac with Xcode").waitFor();
  }
  await page.getByRole("button", { name: "Approve" }).click();
  await page.locator(".badge.approved").waitFor();

  for (const locale of ["en-US", "zh-CN"]) {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, locale });
    t.after(() => phone.close());
    await phone.goto(`${server.url}#/p/demo`);
    await phone.locator(".window img").waitFor();
    await shoot(phone, `window-phone-${locale}`);
  }
});
