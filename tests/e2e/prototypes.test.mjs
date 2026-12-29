// End to end on a throwaway copy of the example shop: real installs, the real
// CLI and a real browser. Set PROTO_E2E_DIR to keep and reuse the project, and
// PROTO_E2E_SHOTS to collect screenshots.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { markChecked, workspaceAt } from "../../skills/design-prototype/scripts/lib/workspace.mjs";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const cli = path.join(repo, "skills/design-prototype/scripts/proto.mjs");
const project = path.join(process.env.PROTO_E2E_DIR ?? fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "proto-e2e-")), "shop");
const shots = process.env.PROTO_E2E_SHOTS;
const PROTOTYPES = ["refund-desk", "class-booking", "restock"];

/** @param {string[]} args @returns {Promise<{ code: number, out: string }>} */
const proto = (...args) =>
  new Promise((resolve) => execFile(process.execPath, [cli, ...args, "--project", project], { maxBuffer: 1e8 }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, out: stdout + stderr })));
const git = (/** @type {string[]} */ ...args) => execFileSync("git", args, { cwd: project, encoding: "utf8" });
const read = (/** @type {string} */ file) => fs.readFileSync(path.join(project, ".prototypes", file), "utf8");
const write = (/** @type {string} */ file, /** @type {string} */ text) => {
  fs.mkdirSync(path.dirname(path.join(project, ".prototypes", file)), { recursive: true });
  fs.writeFileSync(path.join(project, ".prototypes", file), text);
};

before(async () => {
  // Start from committed sources; keep node_modules when reusing a folder.
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "examples/shop"], { cwd: repo, encoding: "utf8" }).trim().split("\n");
  for (const id of [...PROTOTYPES, "reviews", "bad", "tailwind3"]) fs.rmSync(path.join(project, ".prototypes", id), { recursive: true, force: true });
  for (const file of files) {
    const target = path.join(project, path.relative("examples/shop", file));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(repo, file), target);
  }
  if (!fs.existsSync(path.join(project, "node_modules"))) execFileSync("npm", ["install", "--no-audit", "--no-fund"], { cwd: project, shell: process.platform === "win32" });
  if (!fs.existsSync(path.join(project, ".git"))) {
    git("init", "-q");
    git("add", "-A");
    git("-c", "user.name=test", "-c", "user.email=test@localhost", "commit", "-qm", "start");
  }
  for (const args of [["shadcn"], ["paper"], ["project", "--platform", "web", "--dir", "src/components"]]) {
    const { code, out } = await proto("add-system", ...args);
    assert.equal(code, 0, out);
  }
});

after(async () => {
  await proto("stop");
  if (!process.env.PROTO_E2E_DIR) fs.rmSync(path.dirname(project), { recursive: true, force: true });
});

// The groups use separate prototypes, so they can run side by side.
describe("design-prototype", { concurrency: true }, () => {
  describe("inventory comes from the real exports", { concurrency: true }, () => {
    test("shadcn", async () => {
      const { out } = await proto("components", "shadcn", "Button", "FancyTimeline");
      assert.match(out, /variant\?: .*"destructive"/);
      assert.match(out, /FancyTimeline: NOT IN THIS SYSTEM/);
    });
    test("React Native Paper, with compound parts", async () => {
      const { out } = await proto("components", "paper");
      assert.match(out, /Appbar \{Content, Action, BackAction, Header\}/);
      assert.match(out, /MD3LightTheme\.colors: primary/);
    });
    test("the project's own components, props and variables", async () => {
      const { out } = await proto("components", "project");
      assert.match(out, /"~\/components": ActionButton, Panel, StockTag, TextField/);
      assert.match(out, /--shop-accent: #1f6b4a/);
      assert.match((await proto("components", "project", "ActionButton")).out, /tone\?: "primary" \| "quiet" \| "warning"/);
    });
  });

  describe("the checker rejects what is not in the design system", { concurrency: 1 }, () => {
    /** @param {string} system @param {string} platform @param {string} page @param {{ name: string, note: string }[]} [missing] */
    async function checkPage(system, platform, page, missing = []) {
      write("bad/prototype.json", JSON.stringify({ id: "bad", name: "Bad", platform, system, pages: [{ id: "home", title: "Home" }], flow: [], missing }));
      write("bad/flow.tsx", 'import { defineFlow } from "@prototype/runtime";\nimport { Home } from "./home";\nexport default defineFlow({ start: "home", pages: { home: Home } });\n');
      write("bad/home.tsx", page);
      return proto("check", "bad", "--static");
    }
    after(() => fs.rmSync(path.join(project, ".prototypes", "bad"), { recursive: true, force: true }));

    test("made-up components, modules, parts and variants", async () => {
      const { code, out } = await checkPage("shadcn", "web", `import { Button, SuperButton } from "@/components/ui/button";
  import { Timeline } from "@/components/ui/timeline";
  export function Home() {
    return (
      <>
        <SuperButton />
        <Timeline />
        <Button variant="sparkly">Go</Button>
      </>
    );
  }`);
      if (shots) fs.writeFileSync(path.join(shots, "checker-rejects.txt"), out);
      assert.equal(code, 1, out);
      assert.match(out, /home\.tsx:1 {2}unknown-component: "SuperButton" is not exported.*Similar real components: Button/);
      assert.match(out, /home\.tsx:2 {2}unknown-component: "@\/components\/ui\/timeline" does not exist/);
      assert.match(out, /home\.tsx:8 {2}types: .*"sparkly"/);
    });

    test("hand-made lookalikes and ways around the check", async () => {
      const { code, out } = await checkPage("shadcn", "web", `import { createElement } from "react";
  import { ActionButton } from "../../src/components";
  function Card() { return <div />; }
  const IconButton = () => <span />;
  export function Home() {
    return (
      <>
        <button>Raw</button>
        <div onClick={() => {}}>Clickable</div>
        <span role="switch" />
        <input type="checkbox" />
        <meter role="slider" />
        <div className="rounded-lg border p-4">Boxed</div>
        <p style={{ color: "#ff0000" }}>Red</p>
        {createElement("button")}
        <Card />
        <IconButton />
        <ActionButton />
      </>
    );
  }`);
      assert.equal(code, 1, out);
      for (const line of [
        /:2 {2}forbidden-import/, /:3 {2}shadowed-component/, /:4 {2}handmade: Local component "IconButton"/, /:8 {2}handmade: <button>/, /:9 {2}handmade: <div onClick>/,
        /:10 {2}handmade: <span role="switch">/, /:11 {2}handmade: <input type="checkbox">.*Checkbox/, /:12 {2}handmade: .*Slider/, /warn {2}bad\/home\.tsx:13 {2}lookalike: .*Card/,
        /warn {2}bad\/home\.tsx:14 {2}hardcoded-color/, /:15 {2}dynamic-element/,
      ]) assert.match(out, line);
    });

    test("React Native primitives that Paper replaces, and HTML", async () => {
      const { code, out } = await checkPage("paper", "mobile", `import { Text, TextInput, TouchableOpacity, View } from "react-native";
  import { Card, Carousel } from "react-native-paper";
  export const Home = () => <View><Text>Hi</Text><TextInput /><TouchableOpacity /><div /><Card.Hero /><Carousel /></View>;`);
      assert.equal(code, 1, out);
      for (const line of [/react-native's Text .*Use Text/, /react-native's TextInput .*Use TextInput/, /TouchableOpacity .*Use TouchableRipple/, /"Carousel" is not exported by "react-native-paper"/, /html-in-mobile: <div>/])
        assert.match(out, line);
    });

    test("gaps must be declared, and declared gaps must be real", async () => {
      const page = "export const Home = () => <select />;";
      assert.match((await checkPage("project", "web", page)).out, /undeclared-gap: <select>.*no Select/);
      const declared = await checkPage("project", "web", page, [{ name: "Select", note: "Native for now" }]);
      assert.equal(declared.code, 0, declared.out);
      assert.match((await checkPage("project", "web", page, [{ name: "Panel", note: "?" }])).out, /not-missing: .*"Panel"/);
    });

    test("a system cannot be used on the wrong platform", async () => {
      const { code, out } = await proto("create", "wrong", "--platform", "mobile", "--system", "shadcn");
      assert.equal(code, 2);
      assert.match(out, /does not fit platform "mobile"/);
      assert.match((await proto("create", "wrong", "--platform", "swiftui", "--system", "shadcn")).out, /not supported yet/);
    });
  });

  describe("prototypes, collection and review", { concurrency: 1 }, () => {
    test("all three flows pass the full check and leave business code alone", async () => {
      const results = await Promise.all(PROTOTYPES.map((id) => proto("check", id)));
      for (const [i, { code, out }] of results.entries()) assert.equal(code, 0, `${PROTOTYPES[i]}\n${out}`);
      const screens = (/** @type {string} */ id, /** @type {string} */ size) => fs.readdirSync(path.join(project, ".prototypes", id, "screens", size)).sort();
      assert.deepEqual(screens("refund-desk", "desktop"), screens("refund-desk", "phone"));
      assert.deepEqual(screens("class-booking", "phone"), ["bookings--empty.png", "bookings.png", "class--full.png", "class.png", "classes--empty.png", "classes.png", "confirm.png"]);
      const outside = git("status", "--porcelain").split("\n").filter((line) => line && !line.includes(".prototypes/") && !line.includes("package-lock.json"));
      assert.deepEqual(outside, []);
      if (shots) for (const id of PROTOTYPES) fs.cpSync(path.join(project, ".prototypes", id, "screens"), path.join(shots, id), { recursive: true });
    });

    test("a broken walk fails and keeps the previous screenshots", async () => {
      const walk = read("restock/walk.mjs");
      const shot = path.join(project, ".prototypes/restock/screens/desktop/stock.png");
      const saved = fs.statSync(shot).mtimeMs;
      write("restock/walk.mjs", "export default async function walk() {}\n");
      const { code, out } = await proto("check", "restock");
      write("restock/walk.mjs", walk);
      assert.equal(code, 1);
      assert.match(out, /walk\.mjs never reached page "request"/);
      assert.equal(fs.statSync(shot).mtimeMs, saved);
    });

    test("needs changes, revised, approved: a full round through the page", async () => {
      const url = (await proto("serve")).out.match(/http:\/\/\S+/)?.[0];
      assert.ok(url);
      assert.equal((await proto("serve")).out.match(/http:\/\/\S+/)?.[0], url, "serve reuses the running server");
      // After an update, serve replaces a server that still runs the old version.
      const old = JSON.parse(read(".cache/server.json"));
      write(".cache/server.json", JSON.stringify({ ...old, version: "0.0.0" }));
      assert.equal((await proto("serve")).out.match(/http:\/\/\S+/)?.[0], url, "the address stays the same");
      assert.notEqual(JSON.parse(read(".cache/server.json")).pid, old.pid);
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
        page.setDefaultTimeout(10_000);
        /** @type {string[]} */
        const problems = [];
        page.on("pageerror", (error) => problems.push(error.message));
        page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
        const shoot = async (/** @type {string} */ name) => {
          if (!shots) return;
          for (const [size, width, height] of /** @type {const} */ ([["desktop", 1440, 900], ["phone", 390, 844]])) {
            await page.setViewportSize({ width, height });
            await page.waitForTimeout(300);
            await page.screenshot({ path: path.join(shots, `collection-${name}.${size}.png`), fullPage: true });
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name} overflows at ${size}`);
          }
          await page.setViewportSize({ width: 1440, height: 900 });
        };
        const chip = (/** @type {string} */ name) => page.getByRole("button", { name: new RegExp(`^${name} ?\\d`) });

        // Cards show what the spec asks for.
        await page.goto(url);
        const card = page.getByRole("link", { name: /预约健身课/ });
        for (const text of ["移动端", "React Native Paper", "Calendar", "待审核", "更新时间"]) await card.getByText(text).waitFor();
        assert.equal(await page.locator(".card img").count(), 3);
        await shoot("list");

        // The preview is the working prototype, and tabs follow it.
        await card.click();
        const preview = page.frameLocator("iframe");
        await preview.getByText("流瑜伽").click();
        await page.locator('.tabs [aria-pressed="true"]', { hasText: "课程详情" }).waitFor();
        await page.getByRole("button", { name: "小屏手机" }).click();
        assert.match((await page.locator("iframe").getAttribute("style")) ?? "", /width: 360px/);
        await page.getByRole("button", { name: "截图", exact: true }).click();
        await page.getByText("这个尺寸没有截图").waitFor();
        await page.getByRole("button", { name: "手机", exact: true }).click();
        await page.getByAltText("课程详情 截图, 手机").waitFor();
        await shoot("screenshots");
        await page.getByRole("button", { name: "可操作原型" }).click();

        // Round 1: the user asks for changes, for the flow and for one page.
        await page.getByRole("button", { name: "需要修改" }).click();
        await page.getByText("请先写下要修改的意见").waitFor();
        await page.getByLabel("意见", { exact: true }).fill("[测试数据] 整体不错, 按钮文案再明确一点");
        await page.getByRole("button", { name: "+ 再加一条" }).click();
        await page.getByLabel("意见针对").selectOption("class");
        await page.getByLabel("意见", { exact: true }).fill("[测试数据] 预约按钮要写清楚是哪节课");
        await page.reload(); // Drafts must survive this.
        await page.getByText("按钮文案再明确一点").waitFor();
        await page.getByRole("button", { name: "需要修改" }).click();
        await page.locator(".badge.changes").waitFor();
        await page.getByText("已保存意见").waitFor();
        await shoot("changes");
        const saved = JSON.parse(read("reviews/class-booking.json"));
        assert.deepEqual(saved.history[0].comments.map((/** @type {any} */ c) => c.page), [null, "class"]);

        // The agent reads the comments, revises, checks and resubmits.
        const todo = await proto("reviews");
        assert.match(todo.out, /page class \(课程详情\): \[测试数据\] 预约按钮要写清楚是哪节课/);
        assert.match(todo.out, /whole flow: /);
        assert.doesNotMatch(todo.out, /refund-desk/);
        write("class-booking/pages/class.tsx", read("class-booking/pages/class.tsx").replace('"预约"}', "`预约${item.name}`}"));
        write("class-booking/walk.mjs", read("class-booking/walk.mjs").replace('{ name: "预约" }', '{ name: "预约流瑜伽" }'));
        assert.match((await proto("resubmit", "class-booking", "--note", "x")).out, /Run "check class-booking" first/);
        const checked = await proto("check", "class-booking");
        assert.equal(checked.code, 0, checked.out);
        assert.equal((await proto("resubmit", "class-booking", "--note", "[测试数据] 预约按钮现在写明课程名称")).code, 0);

        // Round 2: back to waiting, with the note and the earlier comments, then approved.
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await page.locator(".badge.pending").waitFor();
        await page.getByText("预约按钮现在写明课程名称").waitFor();
        await page.locator(".history").getByText("预约按钮要写清楚是哪节课").waitFor();
        assert.equal(await page.getByText("已保存意见").count(), 0, "the old confirmation is gone");
        await page.getByRole("button", { name: "课程详情" }).click();
        await preview.getByRole("button", { name: "预约流瑜伽" }).waitFor();
        await shoot("resubmitted");
        await page.getByRole("button", { name: "通过", exact: true }).click();
        await page.locator(".badge.approved").waitFor();
        await shoot("approved");

        // The other one goes through the same round, so both end up approved.
        await page.goto(`${url}#/p/refund-desk`);
        await preview.getByText("SO-1042").waitFor();
        await shoot("web");
        await page.getByLabel("意见", { exact: true }).fill("[测试数据] 标题写成退款订单");
        await page.getByRole("button", { name: "需要修改" }).click();
        await page.locator(".badge.changes").waitFor();
        write("refund-desk/pages/orders.tsx", read("refund-desk/pages/orders.tsx").replace('title="订单"', 'title="退款订单"'));
        assert.equal((await proto("check", "refund-desk")).code, 0);
        assert.equal((await proto("resubmit", "refund-desk", "--note", "[测试数据] 标题已改为退款订单")).code, 0);
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await page.locator(".badge.pending").waitFor();
        await preview.getByRole("heading", { name: "退款订单" }).waitFor();
        await page.getByRole("button", { name: "通过", exact: true }).click();
        await page.locator(".badge.approved").waitFor();
        assert.match((await proto("reviews")).out, /Nothing needs changes/);

        await page.getByRole("link", { name: /返回原型集/ }).click();
        await chip("已通过").click();
        assert.equal(await page.locator(".card").count(), 2);
        await chip("待审核").click();
        assert.equal(await page.locator(".card").count(), 1);
        await chip("需要修改").click();
        await page.getByText("没有这个状态的原型").waitFor();
        await chip("全部").click();
        await shoot("list-reviewed");

        // Prototype code runs in another origin and cannot approve itself.
        await page.goto(`${url}#/p/restock`);
        await preview.getByText("低库存").waitFor();
        const frame = page.frames().find((f) => f !== page.mainFrame());
        const attempt = await frame?.evaluate(async (target) => {
          try {
            return (await fetch(`${target}api/prototypes/restock/reviews`, { method: "POST", mode: "no-cors", body: "{}" })).type;
          } catch (error) {
            return String(error);
          }
        }, url);
        assert.ok(attempt);
        assert.equal(fs.existsSync(path.join(project, ".prototypes/reviews/restock.json")), false);
        assert.deepEqual(problems.filter((text) => !text.includes("403")), []);

        // A queued comment on a page the agent then removes must still be sendable.
        await page.getByLabel("意见针对").selectOption("sent");
        await page.getByLabel("意见", { exact: true }).fill("[测试数据] 这一页的意见不能丢");
        await page.getByRole("button", { name: "+ 再加一条" }).click();
        const trimmed = JSON.parse(read("restock/prototype.json"));
        trimmed.pages = trimmed.pages.filter((/** @type {any} */ p) => p.id !== "sent");
        trimmed.flow = trimmed.flow.filter((/** @type {any} */ f) => f.from !== "sent" && f.to !== "sent");
        write("restock/prototype.json", JSON.stringify(trimmed));
        markChecked(workspaceAt(project), "restock");
        await page.getByRole("button", { name: "需要修改" }).click();
        await page.getByText("原型刚刚更新过").waitFor();
        await page.getByRole("button", { name: "已提交" }).waitFor({ state: "detached" });
        await page.getByRole("button", { name: "需要修改" }).click();
        await page.locator(".badge.changes").waitFor();
        assert.deepEqual(JSON.parse(read("reviews/restock.json")).history[0].comments, [{ page: null, text: "[测试数据] 这一页的意见不能丢" }]);
      } finally {
        await browser.close();
      }
    });
  });
});
