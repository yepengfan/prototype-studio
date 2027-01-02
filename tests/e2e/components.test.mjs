// A new component on its whole way, on a throwaway copy of the example shop: declared in a
// prototype, checked, commented on, approved, added to the project, and used by the next prototype.
// Set PROTO_E2E_DIR to keep and reuse the project, and PROTO_E2E_SHOTS to collect screenshots.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const cli = path.join(repo, "skills/design-prototype/scripts/proto.mjs");
const project = path.join(process.env.PROTO_E2E_DIR ?? fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "proto-e2e-")), "shop-components");
const shots = process.env.PROTO_E2E_SHOTS;

/** @param {string[]} args @returns {Promise<{ code: number, out: string }>} */
const proto = (...args) =>
  new Promise((resolve) => execFile(process.execPath, [cli, ...args, "--project", project], { maxBuffer: 1e8 }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, out: stdout + stderr })));
const git = (/** @type {string[]} */ ...args) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@localhost", ...args], { cwd: project, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const at = (/** @type {string} */ file) => path.join(project, file);
const read = (/** @type {string} */ file) => fs.readFileSync(at(`.prototypes/${file}`), "utf8");
const write = (/** @type {string} */ file, /** @type {string} */ text) => {
  fs.mkdirSync(path.dirname(at(`.prototypes/${file}`)), { recursive: true });
  fs.writeFileSync(at(`.prototypes/${file}`), text);
};
const ok = async (/** @type {string[]} */ ...args) => {
  const { code, out } = await proto(...args);
  assert.equal(code, 0, out);
  return out;
};

/** What the example already has of the end of the way. The tests begin before it. */
const inProject = ["src/components/quantity-stepper.tsx", "src/components/quantity-stepper.module.css"];
const exported = 'export { QuantityStepper } from "./quantity-stepper";\n';
const addToProject = () => {
  for (const file of inProject) fs.copyFileSync(path.join(repo, "examples/shop", file), at(file));
  fs.appendFileSync(at("src/components/index.ts"), exported);
};

before(async () => {
  const modules = at("node_modules");
  const keep = fs.existsSync(modules);
  if (fs.existsSync(project)) for (const name of fs.readdirSync(project)) if (name !== "node_modules") fs.rmSync(at(name), { recursive: true, force: true });
  for (const file of execFileSync("git", ["ls-files", "-co", "--exclude-standard", "examples/shop"], { cwd: repo, encoding: "utf8" }).trim().split("\n")) {
    const local = path.relative("examples/shop", file);
    if (inProject.includes(local) || /^\.prototypes\/(reviews\/|components\.json|refund-desk|class-booking|restock)/.test(local)) continue;
    fs.mkdirSync(path.dirname(at(local)), { recursive: true });
    fs.copyFileSync(path.join(repo, file), at(local));
  }
  fs.writeFileSync(at("src/components/index.ts"), fs.readFileSync(at("src/components/index.ts"), "utf8").replace(exported, ""));
  if (!keep) execFileSync("npm", ["install", "--no-audit", "--no-fund"], { cwd: project, shell: process.platform === "win32" });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "start");
  await ok("find", "--platform", "web");
  await ok("confirm", "project", "--all");
});

after(async () => {
  await proto("stop");
  if (!process.env.PROTO_E2E_DIR) fs.rmSync(path.dirname(project), { recursive: true, force: true });
});

describe("new components", { concurrency: 1 }, () => {
  describe("the check", { concurrency: 1 }, () => {
    const entry = { name: "RatingStars", title: "Rating", why: "Nothing shows a rating.", closest: "StockTag", howTo: ["Click a star"] };
    const component = `import styles from "./RatingStars.module.css";
export function RatingStars({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return <div role="group" aria-label="Rating">{[1, 2, 3].map((n) => <button key={n} type="button" className={styles.star} aria-label={\`\${n} stars\`} aria-pressed={n <= value} onClick={() => onChange(n)}>*</button>)}</div>;
}
`;
    const samples = `import { Sample } from "@prototype/runtime";
import { RatingStars } from "./RatingStars";
export default function Samples() {
  return <><Sample title="None"><RatingStars value={0} onChange={() => {}} /></Sample><Sample title="All"><RatingStars value={3} onChange={() => {}} /></Sample></>;
}
`;
    const home = `import { useState } from "react";
import { RatingStars } from "./components/RatingStars/RatingStars";
export function Home() {
  const [value, setValue] = useState(1);
  return <RatingStars value={value} onChange={setValue} />;
}
`;
    const folder = "rate/components/RatingStars";
    /** Everything right, apart from what a test changes. @param {Record<string, string | null>} files @param {Record<string, unknown>} [info] @param {string} [flags] */
    async function check(files, info = {}, flags = "") {
      fs.rmSync(at(".prototypes/rate"), { recursive: true, force: true });
      const all = {
        "rate/prototype.json": JSON.stringify({ id: "rate", name: "Rate", platform: "web", system: "project", pages: [{ id: "home", title: "Home", howTo: ["Click"] }], flow: [], components: [entry], missing: [], ...info }),
        "rate/flow.tsx": 'import { defineFlow } from "@prototype/runtime";\nimport { Home } from "./home";\nexport default defineFlow({ start: "home", pages: { home: Home } });\n',
        "rate/walk.mjs": "export default async () => {};\n",
        "rate/home.tsx": home,
        [`${folder}/RatingStars.tsx`]: component,
        [`${folder}/RatingStars.module.css`]: ".star { color: var(--shop-accent); }\n",
        [`${folder}/RatingStars.samples.tsx`]: samples,
        ...files,
      };
      for (const [file, text] of Object.entries(all)) if (text !== null) write(file, text);
      return proto(...["check", "rate", flags].filter(Boolean));
    }
    after(() => fs.rmSync(at(".prototypes/rate"), { recursive: true, force: true }));

    test("one that is complete passes, and may be made from plain elements", async () => {
      const { code, out } = await check({});
      assert.equal(code, 0, out);
      assert.match(out, /screens\/phone\/\+RatingStars\.png/);
      assert.deepEqual(JSON.parse(read("rate/screens/components.json")), { RatingStars: ["home"] });
    });

    test("the declaration and the code are compared both ways", async () => {
      const errorOf = async (/** @type {Parameters<typeof check>} */ ...args) => {
        const { code, out } = await check(...args);
        assert.notEqual(code, 0, out);
        return out;
      };
      assert.match(await errorOf({ [`${folder}/RatingStars.tsx`]: null }, {}, "--static"), /declares the new component "RatingStars", but components\/RatingStars\/RatingStars\.tsx does not exist/);
      assert.match(await errorOf({ [`${folder}/RatingStars.samples.tsx`]: null }, {}, "--static"), /has no samples/);
      assert.match(await errorOf({}, { components: [] }, "--static"), /components\/RatingStars is a new component that prototype\.json does not declare/);
      assert.match(await errorOf({ "rate/home.tsx": "export const Home = () => <p>Hi</p>;\n" }, {}, "--static"), /"RatingStars" is declared as a new component, but no page uses it/);
      assert.match(await errorOf({ "rate/home.tsx": home.replace("return <RatingStars", "return value > 9 && <RatingStars") }), /no page or state in the pictures shows it/);
      assert.match(await errorOf({}, { components: [{ ...entry, closest: "StockLabel" }] }, "--static"), /"closest" of "RatingStars" names "StockLabel"/);
      assert.match(await errorOf({}, { components: [{ ...entry, why: "" }] }, "--static"), /needs a "why"/);
      assert.match(await errorOf({ "rate/home.tsx": `${home}export const Raw = () => <button>Raw</button>;\n` }, {}, "--static"), /undeclared-gap: <button>.*make it a new component: references\/new-components\.md/);
    });

    test("one that only another new component uses is in use too, as long as that one is", async () => {
      const star = `import { Star } from "../Star/Star";\nexport const RatingStars = ({ value, onChange }: { value: number; onChange: (value: number) => void }) => <div role="group" aria-label="Rating">{[1, 2, 3].map((n) => <Star key={n} n={n} on={n <= value} onClick={() => onChange(n)} />)}</div>;\n`;
      const files = {
        [`${folder}/RatingStars.tsx`]: star,
        "rate/components/Star/Star.tsx": "export const Star = ({ n, on, onClick }: { n: number; on: boolean; onClick: () => void }) => <button type=\"button\" aria-label={`${n} stars`} aria-pressed={on} onClick={onClick}>*</button>;\n",
        "rate/components/Star/Star.samples.tsx": 'import { Sample } from "@prototype/runtime";\nimport { Star } from "./Star";\nexport default () => <><Sample title="Off"><Star n={1} on={false} onClick={() => {}} /></Sample><Sample title="On"><Star n={2} on onClick={() => {}} /></Sample></>;\n',
      };
      const components = [entry, { ...entry, name: "Star", title: "Star" }];
      const { code, out } = await check(files, { components });
      assert.equal(code, 0, out);
      assert.deepEqual(JSON.parse(read("rate/screens/components.json")), { RatingStars: ["home"], Star: ["home"] });
      const unused = await check({ ...files, "rate/home.tsx": "export const Home = () => <p>Hi</p>;\n" }, { components }, "--static");
      for (const name of ["RatingStars", "Star"]) assert.match(unused.out, new RegExp(`"${name}" is declared as a new component, but no page uses it`));
    });

    test("it stands alone: no prototype code, no runtime, no fixed data, colours or text sizes", async () => {
      const { code, out } = await check({
        [`${folder}/RatingStars.tsx`]: `import { go } from "@prototype/runtime";\nimport { max } from "../../data";\nimport styles from "./RatingStars.module.css";\nexport const RatingStars = () => <i className={styles.star} style={{ background: "#fff" }} onClick={() => go("home")}>{max}<b style={{ fontSize: 13 }} /><b className="text-[13px]" /><b style={{ fontSize: "1.2em" }} /></i>;\n`,
        [`${folder}/RatingStars.module.css`]: ".star {\n  box-shadow: 0 1px 2px rgb(0 0 0 / 20%);\n  color: #ffcc00;\n  font-size: 13px;\n  font: 600 1.1rem/20px inherit;\n}\n",
        "rate/data.ts": "export const max = 3;\n",
      }, {}, "--static");
      assert.equal(code, 1, out);
      for (const line of [/RatingStars\.tsx:1 {2}new-component: .*prototype's runtime/, /RatingStars\.tsx:2 {2}new-component: .*needs "\.\.\/\.\.\/data" of this prototype/, /takes no parameters/, /RatingStars\.tsx:4 {2}hardcoded-color/, /module\.css:3 {2}hardcoded-color: "#ffcc00"/, /module\.css:4 {2}fixed-text-size: "font-size: 13px"/]) assert.match(out, line);
      assert.equal(out.match(/RatingStars\.tsx:4 {2}fixed-text-size/g)?.length, 2, out);
      assert.doesNotMatch(out, /module\.css:[25]/);
    });

    test("its samples show that everything can be operated and has a name", async () => {
      const { code, out } = await check({
        [`${folder}/RatingStars.tsx`]: 'export const RatingStars = ({ value, onChange }: { value: number; onChange: (value: number) => void }) => <div><span onClick={() => onChange(1)}>Rate {value}</span><button type="button" onClick={() => onChange(2)} /></div>;\n',
        [`${folder}/RatingStars.samples.tsx`]: samples.replace(/<Sample title="None">.*?<\/Sample>/, ""),
      });
      assert.equal(code, 1, out);
      assert.match(out, /its samples show 1\./);
      assert.match(out, /<span> with "Rate 3" reacts to onClick but is no control/);
      assert.match(out, /a button has no name/);
    });
  });

  test("reviewed, approved, added to the project and used by the next prototype", async () => {
    await ok("check", "gift-box");
    const url = (await ok("serve")).match(/http:\/\/\S+/)?.[0] ?? "";
    assert.match((await proto("handover", "gift-box")).out, /The user has not approved "gift-box"/);

    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: "en-US" });
      page.setDefaultTimeout(10_000);
      /** @type {string[]} */
      const problems = [];
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
      const shoot = async (/** @type {string} */ name) => {
        for (const [size, width, height] of /** @type {const} */ ([["desktop", 1440, 1000], ["phone", 390, 844]])) {
          await page.setViewportSize({ width, height });
          if (shots) {
            await page.waitForTimeout(400);
            await page.screenshot({ path: path.join(shots, `component-${name}.${size}.png`), fullPage: true });
          }
          const fits = page.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth, null, { timeout: 3000 });
          assert.ok(await fits.then(() => true, () => false), `${name} overflows at ${size}`);
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
      };
      const news = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
      const tab = page.locator(".tabs").getByRole("button", { name: "Quantity stepper" });
      const box = page.locator(".component");

      // The first page says that something on it is new, and leads there.
      await page.goto(`${url}#/p/gift-box`);
      await page.getByText("This page uses a new component:").waitFor();
      await shoot("page");
      await page.locator(".new-here").getByRole("button", { name: "Quantity stepper" }).click();
      for (const text of ["The project's text field takes any number", "TextField", "press Tab to reach them", "Only in this prototype"]) await box.getByText(text).waitFor();
      assert.equal(await tab.getByText("New component").count(), 1);
      // The samples work, and the frame is exactly as tall as they are.
      const samples = page.frameLocator("iframe");
      await samples.getByRole("button", { name: "One more: Mountain tea" }).first().click();
      await samples.getByText("3", { exact: true }).first().waitFor();
      const inner = await samples.locator("main").evaluate((main) => main.getBoundingClientRect().height);
      assert.ok(Math.abs(parseFloat((await page.locator("iframe").evaluate((frame) => /** @type {HTMLElement} */ (frame).style.height))) - inner) <= 1);
      await shoot("samples");
      // What an approval starts is said before the click.
      await page.getByText("Approving includes 1 new component:").waitFor();
      await box.getByRole("button", { name: "Fill the box" }).click();
      await page.locator('.tabs [aria-pressed="true"]', { hasText: "Fill the box" }).waitFor();

      // A question and a comment about the component alone.
      await tab.click();
      await page.getByLabel("Question", { exact: true }).fill("Can I type the number?");
      await page.getByRole("button", { name: "Ask", exact: true }).click();
      await page.locator(".thread .where", { hasText: "New component Quantity stepper" }).waitFor();
      assert.equal(await page.getByLabel("Comment on").inputValue(), "+QuantityStepper");
      await page.getByLabel("Comment", { exact: true }).fill("Call the last sample shorter");
      await page.getByRole("button", { name: "Request changes" }).click();
      await page.locator(".badge.changes").waitFor();
      const todo = await ok("reviews");
      assert.match(todo, /- new component QuantityStepper \(Quantity stepper\): Call the last sample shorter/);
      assert.match(todo, /question about new component QuantityStepper \(Quantity stepper\)/);
      assert.match((await proto("handover", "gift-box")).out, /asked for changes/);
      await ok("answer", "gift-box", "q1", "--text", "No, only with the buttons.");
      const file = "gift-box/components/QuantityStepper/QuantityStepper.samples.tsx";
      write(file, read(file).replace("Large amount and a long reason", "Long reason"));
      await ok("check", "gift-box");
      await ok("resubmit", "gift-box", "--note", "The sample is called Long reason");
      await news();
      await page.locator(".badge.pending").waitFor();
      await samples.getByText("Long reason").waitFor();
      await page.waitForTimeout(1100);
      await page.getByRole("button", { name: "Approve", exact: true }).click();
      await page.locator(".badge.approved").waitFor();
      await page.getByText("No agent is listening, so tell yours to propose it to the project:").waitFor();
      await page.getByText("Approved, not in the project yet.").waitFor();
      await shoot("approved");

      // The agent hears of it, and gets everything it needs for a pull request.
      assert.match(await ok("reviews"), /approved "gift-box" with a new component: QuantityStepper\. Propose it to the project now\. What and how: handover gift-box/);
      assert.match(await ok("components", "project"), /New components in other prototypes[\s\S]*QuantityStepper \(Quantity stepper\), approved: \.prototypes\/gift-box\/components\/QuantityStepper/);
      const handover = await ok("handover", "gift-box");
      for (const text of [/Parameters: label: string; value: number; min\?: number; max\?: number; note\?: string; onChange: \(value: number\) => void/, /QuantityStepper\.module\.css/, /Call the last sample shorter/, /You answered: No, only with the buttons/, /are in: src\/components/, /only add the components above/i]) assert.match(handover, text);
      assert.match(handover, /Used on: Fill the box \(also: [^)]+\)\n {2}What the user approved[^\n]*\n {4}\.prototypes\/gift-box\/screens\/desktop\/\+QuantityStepper\.png/);
      assert.doesNotMatch(handover.split("Files that go")[1].split("Samples")[0], /samples/);
      await news();
      await page.getByText("Your agent has been told. Next, it proposes").waitFor();

      // Nothing is claimed that is not there, and a branch is not the project.
      assert.match((await proto("handover", "gift-box", "--added", "QuantityStepper")).out, /No code of the project declares "QuantityStepper"/);
      git("switch", "-qc", "add-stepper");
      addToProject();
      const recorded = await ok("handover", "gift-box", "--added", "QuantityStepper");
      assert.match(recorded, /in src\/components\/quantity-stepper\.tsx[\s\S]*Prototypes may use it from now on/);
      assert.doesNotMatch(recorded, /parameters changed/);
      await news();
      await box.getByText("Added as QuantityStepper on the branch add-stepper, but not in main yet").waitFor();
      assert.equal(await tab.getByText("New component").count(), 1, "a branch is not the project");
      await shoot("branch");

      // The next prototype uses it like any other, without another question to the user.
      assert.match(await ok("find", "project"), /\[chosen\] +QuantityStepper/);
      assert.match(await ok("check", "shelf-count"), /in the collection/);
      // The approved prototype still passes, and its approval stays.
      assert.match(await ok("check", "gift-box"), /is in the project's code by now[\s\S]*in the collection \(approved\)/);

      // The pull request was refused, or is on another branch.
      git("stash", "-qu", "--", ...inProject, "src/components/index.ts");
      await page.waitForTimeout(2100); // git is asked again after two seconds.
      await news();
      await box.getByText("but the code here does not have it").waitFor();
      assert.match(await ok("handover", "gift-box"), /If they refused it, do not propose it again/);

      // Merged: now it is in the project.
      git("stash", "pop", "-q");
      git("add", "src");
      git("commit", "-qm", "Add QuantityStepper");
      git("switch", "-q", "main");
      git("merge", "-q", "add-stepper");
      await page.waitForTimeout(2100);
      await news();
      await box.getByText("In the project, on the branch main, as QuantityStepper").waitFor();
      await tab.getByText("In the project").waitFor();
      assert.equal(await page.locator(".badge.approved").count(), 1);
      await shoot("merged");
      assert.deepEqual(problems, []);

      // Another name, and other parameters: recorded as what it is, never guessed.
      const source = at(inProject[0]);
      fs.writeFileSync(source, fs.readFileSync(source, "utf8").replaceAll("QuantityStepper", "AmountPicker").replace("note?: string", "reason?: string").replace("  note,", "  reason: note,").replace(", note,", ", reason: note,"));
      fs.writeFileSync(at("src/components/index.ts"), fs.readFileSync(at("src/components/index.ts"), "utf8").replace("QuantityStepper", "AmountPicker"));
      assert.match((await proto("handover", "gift-box", "--added", "QuantityStepper")).out, /No code of the project declares/);
      assert.match(await ok("handover", "gift-box", "--added", "QuantityStepper", "--as", "AmountPicker"), /parameters changed on the way: note is gone, new: reason\?: string/);
      git("checkout", "-q", "--", "src");
      await ok("handover", "gift-box", "--added", "QuantityStepper");
    } finally {
      await browser.close();
    }
  });

  test("the same component in a second prototype is one, and a different one under its name is told", async () => {
    fs.cpSync(at(".prototypes/gift-box"), at(".prototypes/second"), { recursive: true });
    const { checked: _checked, ...info } = JSON.parse(read("second/prototype.json"));
    write("second/prototype.json", JSON.stringify({ ...info, id: "second", name: "Second" }));
    // As the files that the user approved, it is the one that the project has.
    assert.match(await ok("check", "second", "--static"), /"QuantityStepper" is in the project's code by now/);
    // And before the project had it.
    for (const file of ["src/components/index.ts", ...inProject, ".prototypes/components.json"]) fs.rmSync(at(file));
    fs.writeFileSync(at("src/components/index.ts"), git("show", "main~1:src/components/index.ts"));
    assert.doesNotMatch(await ok("check", "second", "--static"), /another new component/);
    const file = "second/components/QuantityStepper/QuantityStepper.module.css";
    write(file, read(file).replace("gap: 4px", "gap: 6px"));
    assert.match((await proto("check", "second", "--static")).out, /The prototype "gift-box" has another new component "QuantityStepper", which the user has approved/);
    fs.rmSync(at(".prototypes/second"), { recursive: true });
  });
});
