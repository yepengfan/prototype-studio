// Walks a prototype in a real browser and screenshots every page and state.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { format } from "node:util";
import { UserError, prototypeDir, revisionOf, toPosix } from "../../lib/workspace.mjs";
import { serveFiles } from "../../lib/server.mjs";
import { build } from "./build.mjs";
import { loadTools } from "./tooling.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").Prototype} Prototype
 * @typedef {{ name: string, width: number, height: number, touch: boolean }} Size
 */

const PHONE = { name: "phone", width: 390, height: 844, touch: true };
const DESKTOP = { name: "desktop", width: 1280, height: 800, touch: false };
/** @type {Record<string, Size[]>} */
export const SIZES = { web: [DESKTOP, PHONE], mobile: [PHONE] };
const STEP_TIMEOUT = 5000;

/** Prefer Playwright's own browser, then one that is already installed. */
async function launch(/** @type {import("playwright-core").BrowserType} */ chromium) {
  for (const channel of [undefined, "chrome", "msedge"]) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch {
      // Try the next one.
    }
  }
  throw new UserError(`No browser found. Install one with:\n  cd .prototypes && npx playwright-core install --only-shell chromium`);
}

/** @returns {Promise<import("../index.mjs").Findings & { screens: string[] }>} */
export async function walk(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  const dist = await build(ws, info);
  const script = path.join(prototypeDir(ws, info.id), "walk.mjs");
  if (!fs.existsSync(script)) throw new UserError(`.prototypes/${info.id}/walk.mjs is missing. It drives the flow from the first page to the last.`);
  const steps = (await import(`${pathToFileURL(script).href}?v=${revisionOf(ws, info.id)}`)).default;
  if (typeof steps !== "function") throw new UserError("walk.mjs must default-export an async function.");

  const { chromium } = await loadTools(ws);
  const browser = await launch(chromium);
  const site = await serveFiles(dist);
  // Shots go to the cache first; a failed walk must not replace good screenshots.
  const shots = path.join(ws.cache, info.id, "screens");
  fs.rmSync(shots, { recursive: true, force: true });
  /** @type {import("../index.mjs").Finding[]} */
  const errors = [];
  // Node only prints a failed console.assert and goes on. In walk.mjs it is a check like any other.
  const { assert } = console;
  console.assert = (ok, ...data) => {
    if (ok) return;
    const line = Number(/walk\.mjs\?v=[^:]*:(\d+)/.exec(new Error().stack ?? "")?.[1]);
    const message = `Assertion failed${data.length ? `: ${format(...data)}` : ""}`;
    if (!errors.some((e) => e.line === line && e.message === message)) errors.push({ ...(line ? { file: "walk.mjs", line } : {}), rule: "walk", message });
  };
  try {
    errors.push(...(await Promise.all(SIZES[info.platform].map((size) => walkAt(browser, site.url, info, steps, size, shots)))).flat());
  } finally {
    console.assert = assert;
    await browser.close();
    await site.close();
  }
  if (errors.length) return { errors, warnings: [], screens: listShots(shots) };
  const final = path.join(prototypeDir(ws, info.id), "screens");
  fs.rmSync(final, { recursive: true, force: true });
  fs.cpSync(shots, final, { recursive: true });
  return { errors, warnings: [], screens: listShots(final) };
}

const listShots = (/** @type {string} */ dir) =>
  fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".png")).sort().map((f) => path.join(dir, f)) : [];

async function walkAt(
  /** @type {import("playwright-core").Browser} */ browser,
  /** @type {string} */ url,
  /** @type {Prototype} */ info,
  /** @type {(context: any) => Promise<void>} */ steps,
  /** @type {Size} */ size,
  /** @type {string} */ shots,
) {
  /** @type {import("../index.mjs").Finding[]} */
  const errors = [];
  const fail = (/** @type {string} */ rule, /** @type {string} */ message) => {
    if (!errors.some((e) => e.message === `[${size.name}] ${message}`)) errors.push({ rule, message: `[${size.name}] ${message}` });
  };
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.touch ? 2 : 1,
    hasTouch: size.touch,
    isMobile: size.touch,
    reducedMotion: "reduce",
  });
  context.setDefaultTimeout(STEP_TIMEOUT);
  const page = await context.newPage();
  page.on("pageerror", (error) => fail("page-error", error.message));
  page.on("console", (message) => {
    if (message.type() === "error") fail("console-error", message.text().slice(0, 500));
    // The browser gives no text for one without a message.
    if (message.type() === "assert") fail("console-error", `Assertion failed: ${message.text().slice(0, 500)}`);
  });

  const settle = async (/** @type {string} */ id) => {
    try {
      await page.waitForFunction((wanted) => document.documentElement.dataset.page === wanted, id);
    } catch {
      const actual = await page.evaluate(() => document.documentElement.dataset.page);
      throw new Error(`expected page "${id}", but the prototype shows "${actual}"`);
    }
    await page.evaluate(() => document.fonts.ready);
    // Let menus, toasts and page transitions finish.
    await page.waitForTimeout(400);
  };
  const shoot = async (/** @type {string} */ name) => {
    const file = path.join(shots, size.name, `${name}.png`);
    await page.screenshot({ path: file, fullPage: info.platform === "web", animations: "disabled" });
    const wide = await page.evaluate(() => {
      const limit = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth <= limit + 1) return null;
      const culprit = [...document.querySelectorAll("#root *")].find((el) => el.getBoundingClientRect().right > limit + 1);
      return `${document.documentElement.scrollWidth}px of content in ${limit}px${culprit ? `, first at <${culprit.tagName.toLowerCase()} class="${String(culprit.className).slice(0, 80)}">` : ""}`;
    });
    if (wide) fail("overflow", `"${name}" scrolls sideways: ${wide}`);
  };
  const open = async (/** @type {string} */ id, /** @type {Record<string, string>} */ params) => {
    const query = new URLSearchParams(params).toString();
    // A fresh document each time, so earlier steps cannot leak into the shot.
    await page.goto("about:blank");
    await page.goto(`${url}index.html#/${id}${query ? `?${query}` : ""}`);
    await settle(id);
  };

  /** @type {Set<string>} */
  const reached = new Set();
  try {
    await page.goto(`${url}index.html`);
    await page.waitForFunction(() => "__prototype" in window);
    const flow = await page.evaluate(() => /** @type {any} */ (window).__prototype);
    const listed = info.pages.map((p) => p.id);
    for (const id of listed.filter((id) => !flow.pages.includes(id))) fail("pages", `prototype.json lists page "${id}", but flow.tsx does not define it`);
    for (const id of flow.pages.filter((/** @type {string} */ id) => !listed.includes(id))) fail("pages", `flow.tsx defines page "${id}", but prototype.json does not list it`);
    if (errors.length) return errors;

    const reach = async (/** @type {string} */ id) => {
      if (!listed.includes(id)) throw new Error(`reached("${id}") names a page that is not in prototype.json`);
      await settle(id);
      if (!reached.has(id)) await shoot(id);
      reached.add(id);
    };
    await reach(flow.start);
    try {
      await steps({ page, reached: reach, size: size.name });
    } catch (error) {
      const message = /** @type {Error} */ (error).message.split("\n").slice(0, 8).join("\n    ");
      await page.screenshot({ path: path.join(shots, size.name, "_failed.png") });
      fail("walk", `${message}\n    Screenshot: ${toPosix(path.join(shots, size.name, "_failed.png"))}`);
      return errors;
    }
    for (const id of listed.filter((id) => !reached.has(id))) fail("walk", `walk.mjs never reached page "${id}"`);

    // Reviewers also open pages and states directly.
    for (const item of info.pages) {
      await open(item.id, item.params ?? {});
      for (const state of item.states ?? []) {
        await open(item.id, { ...item.params, state: state.id });
        await shoot(`${item.id}--${state.id}`);
      }
    }
  } catch (error) {
    fail("walk", /** @type {Error} */ (error).message);
  } finally {
    await context.close();
  }
  return errors;
}
