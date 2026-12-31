// Asking on the review page and reading the answer there: the real server and
// commands and a real browser, on a recording made up here, so no Xcode is needed.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { readHistory } from "../../skills/design-prototype/scripts/lib/reviews.mjs";
import { isListening } from "../../skills/design-prototype/scripts/lib/waiting.mjs";
import { markChecked, writeJson } from "../../skills/design-prototype/scripts/lib/workspace.mjs";
import { edit, makeWorkspace } from "../helpers.mjs";

/** @typedef {import("playwright-core").Page} Page */
const cli = fileURLToPath(new URL("../../skills/design-prototype/scripts/proto.mjs", import.meta.url));
const shots = process.env.PROTO_E2E_SHOTS;
/** @type {import("playwright-core").Browser} */
let browser;
before(async () => void (browser = await chromium.launch()));
after(() => browser.close());

const SIZES = /** @type {const} */ ({ small: [1012, 712], large: [1552, 1012] });
const EVENTS = /** @type {Record<number, string>} */ ({ 6: "Design review", 9: "Dentist", 14: "Lunch with Noor", 15: "Interviews", 20: "Team demo", 24: "Autumn hike" });

/** A calendar window, drawn well enough to judge the page around it. */
function drawing(/** @type {string} */ look, /** @type {readonly [number, number]} */ [width, height], open = false) {
  const [back, side, ink, line] = look === "dark" ? ["#1e1e1e", "#2a2a2c", "#eee", "#3a3a3c"] : ["#fff", "#f2f2f4", "#222", "#ddd"];
  const cells = Array.from({ length: 35 }, (_, i) => i - 2).map((day) => `<div style="border:0 solid ${line};border-width:0 1px 1px 0;padding:6px"><i style="font-style:normal;float:right;opacity:${day < 1 || day > 31 ? 0.35 : 1}">${day < 1 ? day + 30 : day > 31 ? day - 31 : day}</i>${EVENTS[day] ? `<b style="display:block;clear:both;overflow:hidden;white-space:nowrap;font-weight:400;border-radius:4px;padding:1px 5px;background:#4a7bd055">${EVENTS[day]}</b>` : ""}</div>`).join("");
  return `<body style="margin:0;font:12px/18px system-ui;color:${ink}"><div style="position:absolute;inset:56px;display:flex;border-radius:12px;overflow:hidden;background:${back};box-shadow:0 0 0 1px ${line},0 18px 40px #0004;width:${width - 112}px;height:${height - 112}px"><aside style="width:180px;padding:52px 14px;background:${side}">My calendars<p>Work</p><p>Home</p><p>Garden club</p></aside><main style="flex:1;display:flex;flex-direction:column"><h1 style="font-size:15px;margin:0;padding:16px">October 2026</h1><div style="flex:1;display:grid;grid-template-columns:repeat(7,1fr);grid-auto-rows:1fr;border-top:1px solid ${line}">${cells}</div></main>${open ? `<aside style="width:210px;padding:52px 16px;background:${side}"><strong style="font-size:15px">Interviews</strong><p>October 15, 13:00 - 16:00</p><p>Room Oak</p></aside>` : ""}</div>`;
}

const HOW_TO = ["Click an event to see its details", { text: "Right-click an event to move or delete it", appOnly: true }, { text: "Press Command-N to add an event", appOnly: true }];

/** @param {import("node:test").TestContext} t */
async function start(t) {
  const ws = makeWorkspace(t, {
    name: "Calendar", platform: "swiftui-mac", system: "apple-mac", description: "Look at the month, open an event and add one.",
    pages: [{ id: "month", title: "Month", howTo: HOW_TO, states: [{ id: "event", title: "Event open", howTo: ["Click Close details to get the whole month back"] }] }, { id: "week", title: "Week" }],
    flow: [{ from: "month", to: "week", action: "Choose Week" }],
  });
  const canvas = await browser.newPage();
  /** @type {Record<string, unknown>} */
  const sets = {};
  for (const look of ["light", "dark"])
    for (const [size, [width, height]] of Object.entries(SIZES)) {
      await canvas.setViewportSize({ width, height });
      for (const [image, open] of /** @type {const} */ ([["month", false], ["month--event", true], ["week", false]])) {
        await canvas.setContent(drawing(look, [width, height], open));
        const file = path.join(ws.dir, `demo/screens/${look}-${size}/${image}.png`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        await canvas.screenshot({ path: file, omitBackground: true });
      }
      const at = [236 + ((width - 292) / 7) * 3, 106 + ((height - 162) / 5) * 2 + 24, (width - 292) / 7, 20];
      sets[`${look}-${size}`] = { size: [width, height], screens: [
        { image: "month", page: "month", keys: ["0"], actions: [{ kind: "tap", label: "Interviews", frame: at, to: 1 }] },
        { image: "month--event", page: "month", state: "event", keys: ["1"], actions: [{ kind: "shortcut", label: "⌘2", to: 2 }] },
        { image: "week", page: "week", keys: ["2"], actions: [] },
      ] };
    }
  await canvas.close();
  writeJson(path.join(ws.dir, "demo/screens/walk.json"), { sets });
  markChecked(ws, "demo");
  const proto = (/** @type {string[]} */ ...args) =>
    new Promise((/** @type {(out: string) => void} */ resolve) => execFile(process.execPath, [cli, ...args, "--project", ws.project], (_error, stdout, stderr) => resolve(stdout + stderr)));
  t.after(() => proto("stop"));
  const url = (await proto("serve")).match(/http:\/\/\S+/)?.[0] ?? "";
  assert.ok(url);
  const open = async (/** @type {import("playwright-core").BrowserContextOptions} */ options = {}) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: "en-US", permissions: ["clipboard-read", "clipboard-write"], ...options });
    t.after(() => page.close());
    page.setDefaultTimeout(8000);
    /** @type {string[]} */
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    t.after(() => assert.deepEqual(problems, []));
    await page.goto(`${url}#/p/demo`);
    await page.locator(".window img").waitFor();
    return page;
  };
  /** Wait for the user in the background, as an agent does. */
  const listen = async () => {
    const heard = proto("wait");
    for (let i = 0; i < 100 && !isListening(ws); i++) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(isListening(ws));
    return () => heard; // A promise of its own would be waited for here.
  };
  return { ws, proto, open, listen, url };
}

const shoot = async (/** @type {Page} */ page, /** @type {string} */ name) => {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name} overflows`);
  const cut = await page.locator(".side button, .side .mark, .howto .mark").evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth + 1 && node.clientWidth > 0).map((node) => node.textContent));
  assert.deepEqual(cut, [], `${name} cuts off text`);
  if (shots) await page.screenshot({ path: path.join(shots, `questions-${name}.png`), fullPage: true });
};
const thread = (/** @type {Page} */ page, /** @type {string} */ text) => page.locator(".thread", { hasText: text });

describe("questions on the review page", { concurrency: true }, () => {
  test("ask, be told the truth about the agent, read the answer, ask back, request a change", async (t) => {
    const { ws, proto, open, listen, url } = await start(t);
    const page = await open();
    const question = page.getByLabel("Question", { exact: true });
    const comment = page.getByLabel("Comment", { exact: true });
    const ask = page.locator(".questions > button");

    // The page and state on show are asked about, and their hints are next to the picture.
    await page.locator(".howto").getByText("Press Command-N").waitFor();
    assert.deepEqual(await page.locator(".howto .on .mark").allTextContents(), ["Only in the app", "Only in the app"]);
    const top = () => page.locator(".device").evaluate((node) => Math.round(node.getBoundingClientRect().top));
    const before = await top();
    await page.locator(".spot").click();
    await page.locator(".howto").getByText("Click Close details").waitFor();
    assert.equal(await page.getByText("Press Command-N").isVisible(), false);
    assert.equal(await top(), before, "the picture does not move");
    await page.getByText("About: Month, Event open").waitFor();

    // Nobody listens: the question is saved, and the page gives the words to pass on.
    await ask.click();
    await page.getByText("Write your question first").waitFor();
    await question.fill("How do I add an event?");
    await ask.click();
    await page.getByText("No agent is listening").waitFor();
    await page.locator(".questions .copy").getByRole("button", { name: "Copy" }).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Answer my questions about the prototype "Calendar" (design-prototype).');
    await thread(page, "How do I add an event?").getByText("Waiting for an answer").waitFor();
    await page.locator(".badge.pending").waitFor();
    assert.equal(await question.inputValue(), "");
    await shoot(page, "open");

    // The agent looks: from now on the page says that it has been told.
    assert.match(await proto("reviews"), /question about page month \(Month\), state event, seen in light-small\n {4}q1: How do I add an event\?/);
    await page.getByText("Your agent has been told. The answer will appear here.").waitFor();

    // The answer arrives while the user types a comment, in the middle of a Chinese word.
    await comment.fill("Make the title ");
    const devtools = await page.context().newCDPSession(page);
    await devtools.send("Input.imeSetComposition", { text: "bi", selectionStart: 2, selectionEnd: 2 });
    await comment.evaluate((node) => Object.assign(window, { typing: node, ended: 0 }) && node.addEventListener("compositionend", () => (/** @type {any} */ (window).ended += 1)));
    await proto("answer", "demo", "q1", "--text", "Press Command-N, or click the plus at the top right. In these pictures only the plus works.", "--suggest", "Show the shortcut in the tooltip of the plus button.");
    await page.getByText("Press Command-N, or click the plus").waitFor();
    assert.deepEqual(await comment.evaluate((node) => [/** @type {any} */ (window).typing === node, document.activeElement === node, /** @type {any} */ (window).ended]), [true, true, 0], "same field, still focused, word unfinished");
    await devtools.send("Input.insertText", { text: "标题" });
    await page.keyboard.type(" bigger");
    assert.equal(await comment.inputValue(), "Make the title 标题 bigger");
    await thread(page, "How do I add an event?").getByText("New answer").waitFor();
    assert.equal(await page.locator(".questions .tell").isVisible(), false);
    await shoot(page, "answered");

    // Ask back, with an agent listening. Typing another question meanwhile stays as well.
    const heard = await listen();
    await page.getByRole("button", { name: "Ask back" }).click();
    await page.locator(".reply textarea").fill("Can I change that shortcut?");
    await question.fill("Something else I am still ty");
    await page.locator(".reply").getByRole("button", { name: "Ask", exact: true }).click();
    assert.match(await heard(), /q2: Can I change that shortcut\?/);
    await page.getByText("Your agent has been told. The answer will appear here.").waitFor();
    await question.focus();
    await proto("answer", "demo", "q2", "--text", "No, that is not built.");
    await page.getByText("No, that is not built.").waitFor();
    await page.keyboard.type("ping");
    assert.equal(await question.inputValue(), "Something else I am still typing");

    // One click makes it a comment. The comment that was being written is kept, too.
    await page.getByRole("button", { name: "Turn into a change request" }).first().click();
    assert.equal(await comment.inputValue(), 'This was not clear to me: "How do I add an event?"\nChange it like this: Show the shortcut in the tooltip of the plus button.');
    assert.equal(await page.getByLabel("Comment on").inputValue(), "month/event");
    await page.locator(".drafts").getByText("Make the title 标题 bigger").waitFor();
    assert.equal(await comment.evaluate((node) => document.activeElement === node), true);
    await shoot(page, "change");

    // Neither the question being typed nor the conversation goes with the review.
    const review = await listen();
    await page.getByRole("button", { name: "Request changes" }).click();
    await page.locator(".badge.changes").waitFor();
    await page.getByText("Comments saved. Your agent has been told.").waitFor();
    assert.match(await review(), /needs changes {2}<- answer this\n.*Make the title 标题 bigger\n.*This was not clear to me/);
    assert.equal(await question.inputValue(), "Something else I am still typing");
    assert.deepEqual(readHistory(ws, "demo").map((e) => e.type), ["question", "answer", "question", "answer", "review"]);

    // A question after an approval leaves it approved, and the card shows what is open and new.
    await page.getByRole("button", { name: "Approve" }).click();
    await page.locator(".badge.approved").waitFor();
    await question.fill("One more thing: does it print?");
    await ask.click();
    await page.locator(".mark", { hasText: "Waiting for an answer" }).waitFor();
    await page.locator(".badge.approved").waitFor();
    await page.getByRole("link", { name: /All prototypes/ }).click();
    await page.locator(".card .marks", { hasText: "1 open question" }).waitFor();
    assert.equal(await page.locator(".mark.fresh").count(), 0, "the earlier answers were read");
    await proto("answer", "demo", "q3", "--text", "No.");
    await page.locator(".card .marks", { hasText: "1 new answer" }).waitFor();
    await page.locator(".badge.approved").waitFor();
    await shoot(page, "card");
    await page.locator(".card").click();
    await page.locator(".thread[open]", { hasText: "does it print" }).getByText("New answer").waitFor();
    assert.equal(await page.locator(".thread[open]").count(), 1, "what was read before is folded");
    await page.goto(url);
    await page.locator(".card").waitFor();
    assert.equal(await page.locator(".card .marks").count(), 0);
  });

  test("the agent changing files, or no server, never takes away what the user types", async (t) => {
    const { ws, proto, open } = await start(t);
    const page = await open();
    const question = page.getByLabel("Question", { exact: true });
    await question.fill("Where is ");
    const file = path.join(ws.dir, "demo/prototype.json");
    const text = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, "{ half a fi");
    await page.getByText("This prototype is being changed").waitFor();
    await page.keyboard.type("the ");
    fs.writeFileSync(file, text);
    edit(ws, "export default { v: 2 };\n");
    await page.waitForTimeout(2500);
    await page.getByText("This prototype is being changed").waitFor();
    // Asking is possible even now, about the version in the pictures.
    await page.keyboard.type("search?");
    await page.locator(".questions > button").click();
    await thread(page, "Where is the search?").waitFor();
    assert.equal(await page.getByText("Asked about an earlier version").count(), 0);
    markChecked(ws, "demo");
    await page.getByText("The prototype was just updated").waitFor();
    await page.getByText("Asked about an earlier version").waitFor();
    assert.equal(await page.getByText("This prototype is being changed").isVisible(), false);

    await question.fill("Without a ");
    await proto("stop");
    await page.getByText("The local server does not answer").waitFor();
    await page.keyboard.type("server");
    await page.locator(".questions > button").click();
    await page.getByText("Could not send the question").waitFor();
    assert.equal(await question.inputValue(), "Without a server");
    await proto("serve");
    await page.getByText("The local server does not answer").waitFor({ state: "hidden" });
    await page.locator(".questions > button").click();
    await thread(page, "Without a server").waitFor();
  });

  test("it works by keyboard alone, and a screen reader hears of the answer", async (t) => {
    const { proto, open } = await start(t);
    const page = await open();
    const focused = () => page.evaluate(() => document.activeElement?.textContent);
    await page.getByLabel("Question", { exact: true }).focus();
    await page.keyboard.type("How do I close it?");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await thread(page, "How do I close it?").waitFor();
    assert.equal(await focused(), "Ask");
    await proto("answer", "demo", "q1", "--text", "With Escape.");
    await page.locator('.questions [role="status"]', { hasText: "New answer to: How do I close it?" }).waitFor();
    assert.equal(await focused(), "Ask");
    await page.keyboard.press("Tab"); // The conversation, which Enter folds.
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), "SUMMARY");
    await page.keyboard.press("Enter");
    assert.equal(await page.getByText("With Escape.").isVisible(), false);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab"); // Past the change request, to Ask back.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await page.keyboard.type("And with the mouse?");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await page.getByText("And with the mouse?").waitFor();
    assert.equal(await focused(), "Ask back");
    // Choosing a page keeps the focus on it.
    await page.locator(".tabs").getByRole("button", { name: "Week" }).focus();
    await page.keyboard.press("Enter");
    assert.equal(await focused(), "Week");
  });

  test("ten questions, long texts, dark pictures and narrow windows, in both languages", async (t) => {
    const { ws, proto, open } = await start(t);
    const long = "I looked for a way to move an event to another day without opening it, tried to drag it with the mouse and with two fingers, and looked in the menu at the top, but nothing happened. ".repeat(3) + "x".repeat(90);
    const file = path.join(ws.dir, "reviews/demo.json");
    const at = new Date().toISOString();
    const { revision } = JSON.parse(fs.readFileSync(path.join(ws.dir, "demo/prototype.json"), "utf8")).checked;
    const history = Array.from({ length: 10 }, (_, i) => [
      { type: "question", id: `q${i + 1}`, at, revision, page: i % 3 ? "month" : null, ...(i % 3 === 1 ? { state: "event", set: "dark-large" } : {}), text: i === 8 ? long : `Question number ${i + 1}?` },
      ...(i < 9 ? [{ type: "answer", question: `q${i + 1}`, at, revision, text: i === 8 ? long : "Click the plus.", ...(i === 8 ? { suggestion: long } : {}) }] : []),
    ]).flat();
    writeJson(file, { history: [{ type: "review", at, revision, verdict: "changes", comments: [{ page: "month", set: "dark-small", text: long }] }, ...history] });
    await proto("reviews");
    for (const [locale, dark] of /** @type {const} */ ([["en-US", "Dark"], ["zh-CN", "深色"]])) {
      const page = await open({ locale });
      assert.equal(await page.locator(".thread").count(), 10);
      await page.getByRole("button", { name: dark }).click();
      await shoot(page, `many-${locale}`);
      const list = page.locator(".thread");
      // Read once, they are folded, but for the open one.
      await page.reload();
      await list.first().waitFor();
      assert.equal(await page.locator(".thread[open]").count(), 1);
      await shoot(page, `folded-${locale}`);
      for (const width of [900, 390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(200);
        await shoot(page, `narrow-${width}-${locale}`);
      }
      await page.evaluate(() => localStorage.clear());
    }
  });
});
