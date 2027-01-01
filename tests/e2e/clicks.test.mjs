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
  assert.equal(await fromRight(page, "Open the app"), 0);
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

test("opening an iPhone prototype says what takes so long and how it ended", async (t) => {
  const { url } = await start(t);
  // Side by side: each waits for the page to ask the server again, every two seconds.
  await Promise.all(/** @type {const} */ ([["en", {}], ["zh", { locale: "zh-CN", viewport: { width: 390, height: 844 } }]]).map(async ([name, options]) => {
    const english = name === "en";
    /** What the server says, without starting a simulator. @type {{ step: string, since: string } | undefined} */
    let opening;
    /** @type {{ status: number, body: object } | undefined} */
    let answer;
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: "en-US", ...options });
    t.after(() => page.close());
    page.setDefaultTimeout(10_000);
    await page.route("**/api/collection", async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      data.prototypes[0].open = "yes";
      data.prototypes[0].pages[0].howTo = ["Tap a plant", { text: "Scroll down for more", appOnly: true }];
      await route.fulfill({ response, json: { ...data, opening: opening ? { demo: opening } : {} } });
    });
    await page.route("**/api/prototypes/demo/open", async (route) => {
      while (!answer && !page.isClosed()) await new Promise((resolve) => setTimeout(resolve, 50));
      if (!answer) return;
      await route.fulfill({ status: answer.status, json: answer.body });
      answer = undefined;
    });
    await page.goto(`${url}#/p/demo`);
    const button = page.getByRole("button", { name: english ? "Open the app" : "打开应用" });
    const says = (/** @type {string} */ text) => page.locator(".opened", { hasText: text }).waitFor();
    await page.getByText(english ? "Only in the app" : "仅在应用中可用").waitFor();
    await page.getByText(english ? "Scrolling, dragging and typing do not work here" : "滚动, 拖动和输入在这里不起作用").waitFor();

    await button.click();
    assert.equal(await button.isDisabled(), true);
    opening = { step: "create", since: new Date().toISOString() };
    await says(english ? "only the first time and takes half a minute to two minutes" : "只有第一次需要");
    await shoot(page, `opening-${name}`);
    opening = { step: "start", since: new Date(Date.now() - 200_000).toISOString() };
    await says(english ? "It is taking longer than usual" : "比平时慢");
    await shoot(page, `opening-slow-${name}`);
    opening = undefined;
    answer = { status: 200, body: { built: false } };
    await says(english ? "after an hour without use it also closes by itself" : "一小时不用也会自动关闭");
    assert.equal(await button.isDisabled(), false);
    await shoot(page, `opened-${name}`);

    answer = { status: 409, body: { code: "opening", error: "busy" } };
    await button.click();
    await says(english ? "Another iPhone prototype is being opened" : "正在打开另一个 iPhone 原型");
    assert.equal(await page.locator(".opened.bad").count(), 1);
    // Opened from another page, or by the agent of this one: the button waits, and is back afterwards.
    opening = { step: "launch", since: new Date().toISOString() };
    await says(english ? "Opening the app in the iPhone simulator" : "正在 iPhone 模拟器中打开应用");
    assert.equal(await button.isDisabled(), true);
    opening = undefined;
    await page.waitForFunction(() => !document.querySelector(".opened")?.textContent);
    assert.equal(await button.isDisabled(), false);
  }));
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

test("a drag shows what was dragged and where to, and leads to the next picture", async (t) => {
  const ws = makeWorkspace(t, {
    name: "Week", platform: "swiftui-mac", system: "apple-mac",
    pages: [{ id: "week", title: "Week", states: [{ id: "moving", title: "While dragging" }, { id: "moved", title: "Moved" }] }], flow: [],
  });
  const size = [1012, 712];
  const drawing = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
  /** @type {Record<string, unknown>} */
  const sets = {};
  for (const look of ["light", "dark"]) {
    const at = { week: [180, 200], "week--moving": [520, 330], "week--moved": [520, 330] };
    for (const [image, [x, y]] of Object.entries(at)) {
      const lines = [1, 2, 3, 4, 5].map((day) => `<i style="position:absolute;top:56px;bottom:56px;left:${56 + day * 170}px;border-left:1px solid #8886"></i>`).join("");
      await drawing.setContent(`<body style="margin:56px;height:600px;border-radius:12px;background:${look === "dark" ? "#222;color:#eee" : "#fff"};font:12px sans-serif">${image}${lines}<b style="position:absolute;left:${x}px;top:${y}px;width:150px;height:44px;border-radius:6px;background:#48f5">Pottery class</b>`);
      const file = path.join(ws.dir, `demo/screens/${look}-small/${image}.avif`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await drawing.screenshot({ path: file, type: "png" });
    }
    const frame = [180, 200, 150, 44];
    sets[`${look}-small`] = { size, screens: [
      // It can be clicked as well as dragged, and to two places.
      { image: "week", page: "week", keys: ["0.0"], actions: [{ kind: "drag", label: "Pottery class", goal: "Thu 15", frame, end: [595, 352], to: 1 }, { kind: "drag", label: "Pottery class", frame, end: [255, 500], to: 2 }, { kind: "tap", label: "Pottery class", frame, to: 2 }] },
      { image: "week--moving", page: "week", state: "moving", keys: ["0.1"], actions: [{ kind: "drop", label: "Pottery class", to: 2 }] },
      { image: "week--moved", page: "week", state: "moved", keys: ["0.2"], actions: [] },
    ] };
  }
  await drawing.close();
  writeJson(path.join(ws.dir, "demo/screens/walk.json"), { sets });
  markChecked(ws, "demo");
  const server = await startCollection(ws);
  t.after(() => server.close());

  for (const [locale, words] of Object.entries({
    "en-US": { drag: 'Continue: drag "Pottery class" to "Thu 15"', by: 'Continue: drag "Pottery class" 278 pt down', drop: "Continue: let go", dark: "Dark", hints: "Show where to click", click: "Click Pottery class" },
    "zh-CN": { drag: '继续: 把 "Pottery class" 拖到 "Thu 15"', by: '继续: 把 "Pottery class" 向下拖 278 点', drop: "继续: 松开", dark: "深色", hints: "显示可点的位置", click: "点击 Pottery class" },
  })) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale });
    t.after(() => page.close());
    page.setDefaultTimeout(10_000);
    const button = (/** @type {string} */ name) => page.getByRole("button", { name, exact: true });
    const image = async (/** @type {string} */ part) => page.waitForFunction((text) => document.querySelector(".window img")?.getAttribute("src")?.includes(text), part);
    const shown = (/** @type {number} */ at) => page.locator(".drag").nth(at).evaluate((node) => getComputedStyle(node).opacity);
    await page.goto(`${server.url}#/p/demo`);
    await image("light-small/week.avif");
    assert.equal(await shown(0), "0", "the picture is covered without being asked");
    await button(words.drag).hover();
    assert.deepEqual([await shown(0), await shown(1)], ["1", "0"]);
    // The arrow starts on the middle of what was dragged and ends where it was let go.
    const box = async (/** @type {string} */ selector) => /** @type {{ x: number, y: number, width: number, height: number }} */ (await page.locator(selector).first().boundingBox());
    const [picture, landing] = [await box(".window img"), await box(".drag .landing")];
    const line = await page.locator(".drag .line path").first().evaluate((node) => {
      const path = /** @type {SVGPathElement} */ (/** @type {unknown} */ (node));
      const tip = Number(/L(\S+) 0L/.exec(path.getAttribute("d") ?? "")?.[1]);
      return [0, tip].map((x) => new DOMPoint(x, 0).matrixTransform(/** @type {DOMMatrix} */ (path.getScreenCTM()))).map(({ x, y }) => [x, y]);
    });
    const scale = picture.width / size[0];
    assert.ok(Math.abs(landing.x + landing.width / 2 - picture.x - 595 * scale) < 2 && Math.abs(landing.y + landing.height / 2 - picture.y - 352 * scale) < 2, JSON.stringify({ picture, landing }));
    for (const [i, [x, y]] of [[255, 222], [595, 352]].entries()) assert.ok(Math.abs(line[i][0] - picture.x - x * scale) < 2 && Math.abs(line[i][1] - picture.y - y * scale) < 2, JSON.stringify({ picture, line }));
    await shoot(page, `drag-light-${locale}`);
    await button(words.by).waitFor();
    await button(words.dark).click();
    await image("dark-small/week.avif");
    await button(words.hints).click();
    assert.deepEqual([await shown(0), await shown(1)], ["1", "1"]);
    await shoot(page, `drag-dark-${locale}`);
    // Clicking it still clicks; dragging has the buttons.
    await button(words.click).click();
    await image("week--moved.avif");
    await page.reload();
    await image("week.avif");
    await button(words.drag).click();
    await image("week--moving.avif");
    await button(words.drop).click();
    await image("week--moved.avif");
  }
});

test("further sizes and light-only states show which pictures exist, and nothing looks as if it were missing", async (t) => {
  const { url } = await sized(t);
  const words = {
    "en-US": { look: ["Light", "Dark", "Larger text"], only: "Light only", hint: "This state was only taken in light mode", sizes: ["402 × 874", "375 × 667"], windows: ["Small window", "Large window", "1000 × 700", "1920 × 1080"], back: "Default" },
    "zh-CN": { look: ["浅色", "深色", "大字号"], only: "仅浅色", hint: "这个状态只有浅色截图", sizes: ["402 × 874", "375 × 667"], windows: ["小窗口", "大窗口", "1000 × 700", "1920 × 1080"], back: "默认" },
  };
  for (const [locale, say] of Object.entries(words))
    for (const [id, sizes, last] of /** @type {const} */ ([["phone", say.sizes, "375x667"], ["desk", say.windows, "1920x1080"]]))
      for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
        const page = await browser.newPage({ viewport, locale });
        page.setDefaultTimeout(10_000);
        await page.goto(`${url}#/p/${id}`);
        const shows = (/** @type {string} */ part) => page.waitForFunction((text) => { const img = document.querySelector(".device img"); return img instanceof HTMLImageElement && img.src.includes(text) && img.complete && img.naturalWidth > 0; }, part);
        const bar = (/** @type {number} */ at) => page.locator(".controls .segmented").nth(at).locator("button");
        const press = async (/** @type {import("playwright-core").Locator} */ of, /** @type {string} */ name) => of.filter({ hasText: name }).first().click();
        await page.locator(".device img").waitFor();
        assert.deepEqual(await bar(1).allTextContents(), sizes);
        await press(bar(0), say.look[1]);
        await press(bar(1), sizes[sizes.length - 1]);
        await shows(`dark-${last}/list.png`);

        // A state that is only there in light says so before it is chosen, and then shows light.
        const states = page.locator(".states button");
        assert.deepEqual(await states.locator(".only").allTextContents(), [say.only]);
        await states.nth(1).click();
        await shows(`light-${last}/list--empty.png`);
        const [light, ...others] = await bar(0).all();
        assert.equal(await light.isEnabled(), true);
        for (const other of others) {
          assert.equal(await other.isDisabled(), true);
          assert.equal(await other.getAttribute("title"), say.hint);
        }
        await shoot(page, `sizes-${id}-${viewport.width}-${locale}`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0, `${id} ${locale} is wider than a screen of ${viewport.width}`);
        // Elsewhere, the look the reviewer had chosen is back.
        await states.nth(2).click();
        await shows(`dark-${last}/list--search.png`);
        await states.nth(1).click();
        await press(bar(1), sizes[0]);
        await shows(id === "phone" ? "light/list--empty.png" : "light-small/list--empty.png");
        await press(states, say.back);
        await shows(id === "phone" ? "dark/list.png" : "dark-small/list.png");
        await page.close();
      }
});

/** An iPhone and a Mac prototype with further sizes and a state that is only taken in light. @param {import("node:test").TestContext} t */
async function sized(t) {
  const pages = [{ id: "list", title: "Plants", states: [{ id: "empty", title: "No plants", lightOnly: true }, { id: "search", title: "Searching" }] }];
  const ws = makeWorkspace(t, { name: "Plants", platform: "swiftui", system: "apple", pages, flow: [] });
  const drawing = await browser.newPage();
  const make = async (/** @type {string} */ id, /** @type {object} */ info, /** @type {string[]} */ looks, /** @type {[string, number, number][]} */ sizes, /** @type {number} */ margin) => {
    /** @type {Record<string, unknown>} */
    const sets = {};
    for (const [size, width, height] of sizes)
      for (const look of looks) {
        const set = size ? `${look}-${size}` : look;
        const images = ["list", ...(look === "light" ? ["list--empty"] : []), "list--search"];
        await drawing.setViewportSize({ width: width + 2 * margin, height: height + 2 * margin });
        for (const image of images) {
          await drawing.setContent(`<body style="margin:${margin}px;height:${height}px;box-sizing:border-box;padding:70px 20px;font:${look === "large" ? 34 : 22}px sans-serif;background:${look === "dark" ? "#222;color:#eee" : "#f2f2f7;color:#111"}">${image}<br>${set}`);
          const file = path.join(ws.dir, id, "screens", set, `${image}.png`);
          fs.mkdirSync(path.dirname(file), { recursive: true });
          await drawing.screenshot({ path: file });
        }
        sets[set] = { size: [width + 2 * margin, height + 2 * margin], screens: images.map((image, i) => ({ image, page: "list", ...(image.includes("--") ? { state: image.split("--")[1] } : {}), keys: [`0/${i}#1`], actions: [] })) };
      }
    writeJson(path.join(ws.dir, id, "prototype.json"), { id, name: id, pages, flow: [], missing: [], ...info });
    writeJson(path.join(ws.dir, id, "screens/walk.json"), { sets });
    markChecked(ws, id);
  };
  await make("phone", { platform: "swiftui", system: "apple", sizes: ["375x667"] }, ["light", "dark", "large"], [["", 402, 874], ["375x667", 375, 667]], 0);
  await make("desk", { platform: "swiftui-mac", system: "apple-mac", sizes: ["1000x700", "1920x1080"] }, ["light", "dark"], [["small", 900, 600], ["large", 1440, 900], ["1000x700", 1000, 700], ["1920x1080", 1920, 1080]], 56);
  await drawing.close();
  const server = await startCollection(ws);
  t.after(() => server.close());
  return { ws, url: server.url };
}
