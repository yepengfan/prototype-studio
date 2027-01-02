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
  // The prototypes around the new component have a test of their own: components.test.mjs.
  const OTHER = ["gift-box", "shelf-count", "components.json", "reviews"];
  for (const id of [...PROTOTYPES, ...OTHER, "bad", "tailwind3"]) fs.rmSync(path.join(project, ".prototypes", id), { recursive: true, force: true });
  for (const file of files) {
    if (OTHER.some((name) => file.startsWith(`examples/shop/.prototypes/${name}`))) continue;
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
  for (const args of [["add-system", "shadcn"], ["add-system", "paper"], ["find", "--platform", "web"], ["confirm", "project", "--all"]]) {
    const { code, out } = await proto(...args);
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
      assert.match(out, /"~\/components": ActionButton, Panel, QuantityStepper, StockTag, TextField/);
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
      assert.match((await proto("create", "wrong", "--platform", "swiftui", "--system", "shadcn")).out, /does not fit platform "swiftui"/);
    });
  });

  // On a copy of the project's system, because the other groups use the real one.
  describe("the project's own components, chosen by the user", { concurrency: 1 }, () => {
    const page = (/** @type {string} */ body) => `import { ActionButton, Panel, StockTag } from "~/components";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@library/components/ui/select";
import { Switch } from "@library/components/ui/switch";
export const Home = () => <Panel title="Restock">${body}</Panel>;`;
    const rest = `<Select defaultValue="a"><SelectTrigger aria-label="Supplier"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="a">Harbour Foods</SelectItem></SelectContent></Select><Switch aria-label="Urgent" /><ActionButton>Order</ActionButton>`;
    before(() => {
      const { discovered: _discovered, ...system } = JSON.parse(read("systems/project/system.json"));
      write("systems/own/system.json", JSON.stringify({ ...system, id: "own" }));
      write("systems/own/setup.tsx", read("systems/project/setup.tsx"));
      write("mixed/prototype.json", JSON.stringify({ id: "mixed", name: "Mixed", platform: "web", system: "own", pages: [{ id: "home", title: "Home" }], flow: [], missing: [] }));
      write("mixed/flow.tsx", 'import { defineFlow } from "@prototype/runtime";\nimport { Home } from "./home";\nexport default defineFlow({ start: "home", pages: { home: Home } });\n');
      write("mixed/walk.mjs", 'export default async ({ page }) => {\n  await page.getByRole("button", { name: "Order" }).waitFor();\n};\n');
    });
    after(() => {
      for (const dir of ["mixed", "systems/own"]) fs.rmSync(path.join(project, ".prototypes", dir), { recursive: true, force: true });
    });

    test("one component's needs are not put on the others in the same index file", async () => {
      const folder = path.join(project, "src/feed");
      fs.mkdirSync(folder);
      fs.writeFileSync(path.join(folder, "index.ts"), 'export { Badge } from "./badge";\nexport { Feed } from "./feed";\nexport { Title } from "./title";\nexport { Crumbs } from "./crumbs";\n');
      fs.writeFileSync(path.join(folder, "badge.tsx"), "export const Badge = ({ text }: { text: string }) => <b>{text}</b>;\n");
      fs.writeFileSync(path.join(folder, "title.tsx"), 'import { Badge } from ".";\nexport const Title = ({ text }: { text: string }) => <h1><Badge text={text} /></h1>;\n');
      fs.writeFileSync(path.join(folder, "use-feed.ts"), 'export const useFeed = () => fetch("/api/feed");\n');
      fs.writeFileSync(path.join(folder, "feed.tsx"), 'import { Badge } from ".";\nimport { useFeed } from "./use-feed";\nexport function Feed() {\n  useFeed();\n  return <Badge text="x" />;\n}\n');
      fs.writeFileSync(path.join(folder, "crumbs.tsx"), 'import { Feed } from ".";\nexport const Crumbs = () => <Feed />;\n');
      // A project file that passes on the framework's own, next to something harmless.
      const link = path.join(project, "node_modules/next");
      const router = path.join(project, "node_modules/wouter");
      for (const [dir, name] of [[link, "link"], [router, "index"]]) {
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, `${name}.d.ts`), "export interface LinkProps { href: string }\nexport declare const Link: (props: LinkProps) => null;\nexport default Link;\n");
      }
      fs.writeFileSync(path.join(folder, "routes.ts"), 'export { default as Link } from "next/link";\nexport { size } from "./size";\n');
      fs.writeFileSync(path.join(folder, "size.ts"), "export const size = 4;\n");
      fs.writeFileSync(path.join(folder, "every.ts"), 'export * from "./deeper";\nexport * from "./size";\n');
      fs.writeFileSync(path.join(folder, "deeper.ts"), 'export * from "wouter";\n');
      fs.writeFileSync(path.join(folder, "types.ts"), 'export type { LinkProps } from "next/link";\n');
      fs.writeFileSync(path.join(folder, "card.tsx"), 'import { LinkProps } from "./types";\nimport type { LinkProps as Same } from "next/link";\nimport { size } from "./every";\nexport const Card = ({ href }: LinkProps & Same) => <i title={href}>{size}</i>;\n');
      fs.writeFileSync(path.join(folder, "nav.tsx"), 'import { Link } from "./routes";\nexport const Nav = () => <Link href="/" />;\n');
      fs.writeFileSync(path.join(folder, "menu.tsx"), 'import { Link } from "./every";\nexport const Menu = () => <Link href="/" />;\n');
      fs.writeFileSync(path.join(folder, "gap.tsx"), 'import { size } from "./routes";\nexport const Gap = () => <i style={{ margin: size }} />;\n');
      write("systems/feed/system.json", read("systems/own/system.json").replace('"id":"own"', '"id":"feed"').replace("src/components", "src/feed"));
      const { out } = await proto("find", "feed");
      for (const dir of [folder, link, router]) fs.rmSync(dir, { recursive: true });
      fs.rmSync(path.join(project, ".prototypes/systems/feed"), { recursive: true });
      assert.match(out, /Can be used in prototypes: 5\n/, out);
      assert.match(out, /\n {2}1: needs its framework's server or router \(next\/link\)\n {4}src\/feed: Nav\n/, out);
      assert.match(out, /Menu\n +needs a router \(wouter\)/, out);
      assert.doesNotMatch(out, /(Card|Gap|Title|Badge)\b.*\n +needs/, out);
      assert.match(out, /\n {2}2: needs the app's data, network or login \(fetch\)\n {4}src\/feed: Crumbs, Feed\n/);
    });

    test("found with their parameters, and refused until the user chose", async () => {
      const { out } = await proto("find", "own");
      assert.match(out, /ActionButton {2}children\?, tone\?/);
      assert.match(out, /Show the user this list/);
      // To explain the list to the user, its parameters can be read. Using them has to wait.
      const look = await proto("components", "own", "ActionButton");
      assert.equal(look.code, 0, look.out);
      assert.match(look.out, /^The user has not chosen yet, so this is only for explaining[^\n]*\n\nActionButton [\s\S]*tone\?: "primary"/);
      assert.match((await proto("components", "own")).out, /"~\/components": ActionButton, [^\n]*StockTag/);
      assert.match((await proto("check", "mixed", "--static")).out, /not-confirmed|has not chosen/);
      const early = await proto("create", "early", "--platform", "web", "--system", "own");
      assert.equal(early.code, 2);
      assert.match(early.out, /has not chosen/);
      assert.match((await proto("confirm", "own", "ActionButton", "Panel")).out, /may use 2: ActionButton, Panel/);
      assert.match((await proto("components", "own", "StockTag")).out, /^StockTag: NOT CHOSEN by the user, so only to look at[^\n]*confirm own StockTag\nStockTag [\s\S]*level/);
    });

    test("the project's own first, then the chosen library, and nothing else", async () => {
      assert.match((await proto("confirm", "own", "--library", "paper")).out, /must be a public library for web/);
      assert.equal((await proto("confirm", "own", "--library", "shadcn")).code, 0);
      assert.match((await proto("components", "own")).out, /"~\/components": ActionButton, Panel\n[\s\S]*"@library\/components\/ui\/select": Select,/);
      write("mixed/home.tsx", page(`<StockTag level="low">Low</StockTag>${rest}`));
      const refused = await proto("check", "mixed", "--static");
      assert.equal(refused.code, 1, refused.out);
      assert.match(refused.out, /not-chosen: The user did not choose the project's "StockTag"/);
      write("mixed/home.tsx", page(rest).replace(", StockTag", ""));
      const { code, out } = await proto("check", "mixed");
      assert.equal(code, 0, out);
      if (shots) fs.cpSync(path.join(project, ".prototypes/mixed/screens"), path.join(shots, "mixed"), { recursive: true });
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

    test("a new component on mobile: React Native Paper's provider lies around the samples", async () => {
      write("dots/prototype.json", JSON.stringify({ id: "dots", name: "Dots", platform: "mobile", system: "paper", pages: [{ id: "home", title: "Home", howTo: ["Tap a dot"] }], flow: [], missing: [], components: [{ name: "DotRating", title: "Dot rating", why: "Paper has nothing to rate with.", closest: "IconButton", howTo: ["Tap a dot to rate"] }] }));
      write("dots/flow.tsx", 'import { defineFlow } from "@prototype/runtime";\nimport { Home } from "./home";\nexport default defineFlow({ start: "home", pages: { home: Home } });\n');
      write("dots/home.tsx", 'import { useState } from "react";\nimport { View } from "react-native";\nimport { DotRating } from "./components/DotRating/DotRating";\nexport function Home() {\n  const [value, setValue] = useState(2);\n  return <View style={{ flex: 1, padding: 16 }}><DotRating label="Service" value={value} onChange={setValue} /></View>;\n}\n');
      write("dots/components/DotRating/DotRating.tsx", 'import { View } from "react-native";\nimport { IconButton } from "react-native-paper";\nexport function DotRating({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {\n  return <View style={{ flexDirection: "row" }}>{[1, 2, 3].map((n) => <IconButton key={n} icon={n <= value ? "circle" : "circle-outline"} accessibilityLabel={`${label}: ${n} of 3`} onPress={() => onChange(n)} />)}</View>;\n}\n');
      write("dots/components/DotRating/DotRating.samples.tsx", 'import { Sample } from "@prototype/runtime";\nimport { DotRating } from "./DotRating";\nexport default function Samples() {\n  return <><Sample title="Empty"><DotRating label="A" value={0} onChange={() => {}} /></Sample><Sample title="Full"><DotRating label="B" value={3} onChange={() => {}} /></Sample></>;\n}\n');
      write("dots/walk.mjs", 'export default async function walk({ page }) {\n  await page.getByLabel("Service: 3 of 3").click();\n}\n');
      const { code, out } = await proto("check", "dots");
      const shot = path.join(project, ".prototypes/dots/screens/phone/+DotRating.png");
      // As high as the two samples, and not as high as the phone.
      const height = fs.existsSync(shot) ? fs.readFileSync(shot).readUInt32BE(20) / 2 : 0;
      fs.rmSync(path.join(project, ".prototypes/dots"), { recursive: true, force: true });
      assert.equal(code, 0, out);
      assert.ok(height > 150 && height < 400, `${height} points`);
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

    test("a failed console.assert fails the walk, in walk.mjs and in the page", async () => {
      const walk = read("restock/walk.mjs");
      write("restock/walk.mjs", walk.replace("{\n", '{\n  console.assert(1 === 1, "fine");\n  console.assert(1 === 2, "%d mugs", 24);\n  await page.evaluate(() => console.assert(false, "in the page"));\n'));
      const { code, out } = await proto("check", "restock");
      write("restock/walk.mjs", walk);
      assert.equal(code, 1, out);
      assert.match(out, /ERROR restock\/walk\.mjs:3 {2}walk: Assertion failed: 24 mugs\n/);
      assert.match(out, /console-error: \[phone\] Assertion failed: in the page/);
      assert.doesNotMatch(out, /fine/);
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
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
        page.setDefaultTimeout(10_000);
        /** @type {string[]} */
        const problems = [];
        page.on("pageerror", (error) => problems.push(error.message));
        page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
        const shoot = async (/** @type {string} */ name, target = page) => {
          for (const [size, width, height] of /** @type {const} */ ([["desktop", 1440, 900], ["phone", 390, 844]])) {
            await target.setViewportSize({ width, height });
            if (shots) {
              await target.waitForTimeout(300);
              await target.screenshot({ path: path.join(shots, `collection-${name}.${size}.png`), fullPage: true });
            }
            // The page lays out again after a resize, so give it a moment.
            const fits = target.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth, null, { timeout: 3000 });
            assert.ok(await fits.then(() => true, () => false), `${name} overflows at ${size}`);
            const cut = await target.locator("button, .badge, .facts dt").evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth && node.clientWidth > 0).map((node) => node.textContent));
            assert.deepEqual(cut, [], `${name} cuts off text at ${size}`);
          }
          await target.setViewportSize({ width: 1440, height: 900 });
        };
        // The page takes no verdict on a version that only just appeared under the pointer.
        const lookedAtIt = () => page.waitForTimeout(1100);
        const chip = (/** @type {string} */ name) => page.getByRole("button", { name: new RegExp(`^${name} ?\\d`) });

        // Cards show what the spec asks for.
        await page.goto(url);
        const card = page.getByRole("link", { name: /Class booking/ });
        for (const text of ["Mobile", "React Native Paper", "Calendar", "Waiting for review", "Updated"]) await card.getByText(text).waitFor();
        assert.equal(await page.locator(".card img").count(), 3);
        await shoot("list");

        // The preview is the working prototype, and tabs follow it.
        await card.click();
        const preview = page.frameLocator("iframe");
        await preview.getByText("Flow yoga").click();
        await page.locator('.tabs [aria-pressed="true"]', { hasText: "Class details" }).waitFor();
        await page.getByRole("button", { name: "Small phone" }).click();
        assert.match((await page.locator("iframe").getAttribute("style")) ?? "", /width: 360px/);
        await page.getByRole("button", { name: "Screenshots", exact: true }).click();
        await page.getByText("No screenshot at this size").waitFor();
        await page.getByRole("button", { name: "Phone", exact: true }).click();
        await page.getByAltText("Class details screenshot, Phone").waitFor();
        await shoot("screenshots");
        await page.getByRole("button", { name: "Prototype", exact: true }).click();

        // Round 1: the user asks for changes, for the flow and for one page.
        await page.getByRole("button", { name: "Request changes" }).click();
        await page.getByText("Write what should change first").waitFor();
        await page.getByLabel("Comment", { exact: true }).fill("[Test data] Looks good, but make the button text clearer");
        await page.getByRole("button", { name: "+ Add another" }).click();
        await page.getByLabel("Comment on").selectOption("class");
        await page.getByLabel("Comment", { exact: true }).fill("[Test data] The Book button should name the class");
        await page.reload(); // Drafts must survive this.
        await page.getByText("make the button text clearer").waitFor();
        await page.getByRole("button", { name: "Request changes" }).click();
        await page.locator(".badge.changes").waitFor();
        await page.getByText("Comments saved").waitFor();
        await shoot("changes");
        const saved = JSON.parse(read("reviews/class-booking.json"));
        assert.deepEqual(saved.history[0].comments.map((/** @type {any} */ c) => c.page), [null, "class"]);

        // The agent reads the comments, revises, checks and resubmits.
        const todo = await proto("reviews");
        assert.match(todo.out, /page class \(Class details\): \[Test data\] The Book button should name the class/);
        assert.match(todo.out, /whole flow: /);
        assert.doesNotMatch(todo.out, /refund-desk/);
        write("class-booking/pages/class.tsx", read("class-booking/pages/class.tsx").replace('"Book"}', "`Book ${item.name}`}"));
        write("class-booking/walk.mjs", read("class-booking/walk.mjs").replace('{ name: "Book" }', '{ name: "Book Flow yoga" }'));
        assert.match((await proto("resubmit", "class-booking", "--note", "x")).out, /Run "check class-booking" first/);
        const checked = await proto("check", "class-booking");
        assert.equal(checked.code, 0, checked.out);
        assert.equal((await proto("resubmit", "class-booking", "--note", "[Test data] The Book button now names the class")).code, 0);

        // Round 2: back to waiting, with the note and the earlier comments, then approved.
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await page.locator(".badge.pending").waitFor();
        await page.getByText("The Book button now names the class").waitFor();
        await page.locator(".history").getByText("The Book button should name the class").waitFor();
        assert.equal(await page.getByText("Comments saved").count(), 0, "the old confirmation is gone");
        await page.getByRole("button", { name: "Class details" }).click();
        await preview.getByRole("button", { name: "Book Flow yoga" }).waitFor();
        await shoot("resubmitted");
        await lookedAtIt();
        await page.getByRole("button", { name: "Approve", exact: true }).click();
        await page.locator(".badge.approved").waitFor();
        await shoot("approved");

        // The other one goes through the same round, so both end up approved.
        await page.goto(`${url}#/p/refund-desk`);
        await preview.getByText("SO-1042").waitFor();
        await shoot("web");
        await page.getByLabel("Comment", { exact: true }).fill("[Test data] Call this page Refund orders");
        await page.getByRole("button", { name: "Request changes" }).click();
        await page.locator(".badge.changes").waitFor();
        write("refund-desk/pages/orders.tsx", read("refund-desk/pages/orders.tsx").replace('title="Orders"', 'title="Refund orders"'));
        assert.equal((await proto("check", "refund-desk")).code, 0);
        assert.equal((await proto("resubmit", "refund-desk", "--note", "[Test data] The title is now Refund orders")).code, 0);
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await page.locator(".badge.pending").waitFor();
        await preview.getByRole("heading", { name: "Refund orders" }).waitFor();
        await lookedAtIt();
        await page.getByRole("button", { name: "Approve", exact: true }).click();
        await page.locator(".badge.approved").waitFor();
        assert.match((await proto("reviews")).out, /Nothing needs changes/);

        await page.getByRole("link", { name: /All prototypes/ }).click();
        await chip("Approved").click();
        assert.equal(await page.locator(".card").count(), 2);
        await chip("Waiting for review").click();
        assert.equal(await page.locator(".card").count(), 1);
        await chip("Needs changes").click();
        await page.getByText("No prototypes with this status").waitFor();
        await chip("All").click();
        await shoot("list-reviewed");

        // Prototype code runs in another origin and cannot approve itself.
        await page.goto(`${url}#/p/restock`);
        await preview.getByText("Low stock").waitFor();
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
        await page.getByLabel("Comment on").selectOption("sent");
        await page.getByLabel("Comment", { exact: true }).fill("[Test data] A comment on this page must not be lost");
        await page.getByRole("button", { name: "+ Add another" }).click();
        const trimmed = JSON.parse(read("restock/prototype.json"));
        trimmed.pages = trimmed.pages.filter((/** @type {any} */ p) => p.id !== "sent");
        trimmed.flow = trimmed.flow.filter((/** @type {any} */ f) => f.from !== "sent" && f.to !== "sent");
        write("restock/prototype.json", JSON.stringify(trimmed));
        markChecked(workspaceAt(project), "restock");
        await page.getByRole("button", { name: "Request changes" }).click();
        await page.getByText("The prototype was just updated").waitFor();
        await page.getByRole("button", { name: "Order sent" }).waitFor({ state: "detached" });
        await lookedAtIt();
        await page.getByRole("button", { name: "Request changes" }).click();
        await page.locator(".badge.changes").waitFor();
        assert.deepEqual(JSON.parse(read("reviews/restock.json")).history[0].comments, [{ page: null, text: "[Test data] A comment on this page must not be lost" }]);

        // The same page and the same review files in Chinese, and English for any other language.
        const inLanguage = async (/** @type {string} */ locale) => {
          const other = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale });
          other.setDefaultTimeout(10_000);
          other.on("pageerror", (error) => problems.push(error.message));
          await other.goto(url);
          return other;
        };
        const chinese = await inLanguage("zh-CN");
        await chinese.getByRole("heading", { name: "原型集" }).waitFor();
        assert.equal(await chinese.locator(".badge", { hasText: "已通过" }).count(), 2);
        await chinese.locator(".card", { hasText: "Restock" }).getByText("需要修改").waitFor();
        await chinese.locator(".card dd", { hasText: /^\d{4}年\d+月\d+日/ }).first().waitFor();
        await shoot("list-zh", chinese);
        await chinese.goto(`${url}#/p/restock`);
        await chinese.getByRole("button", { name: "需要修改" }).click();
        await chinese.getByText("请先写下要修改的意见").waitFor();
        await chinese.locator(".history").getByText("A comment on this page must not be lost").waitFor();
        await shoot("changes-zh", chinese);
        const french = await inLanguage("fr-FR");
        await french.getByRole("heading", { name: "Prototypes" }).waitFor();
        assert.equal(await french.locator("html").getAttribute("lang"), "en");
        assert.deepEqual(problems.filter((text) => !text.includes("403") && !text.includes("409")), []);
      } finally {
        await browser.close();
      }
    });
  });
});
