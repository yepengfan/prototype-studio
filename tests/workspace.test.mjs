import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { addReview, readHistory, resubmit, statusOf } from "../skills/design-prototype/scripts/lib/reviews.mjs";
import { assertId, findProject, infoProblems, markChecked, readPrototype, revisionOf } from "../skills/design-prototype/scripts/lib/workspace.mjs";
import { aliases, hostTsconfig, importPath, matchPattern } from "../skills/design-prototype/scripts/runners/browser/resolve.mjs";
import { discoverSystems } from "../skills/design-prototype/scripts/runners/browser/systems.mjs";
import { runnerFor } from "../skills/design-prototype/scripts/runners/index.mjs";
import { edit, info, makeWorkspace } from "./helpers.mjs";

test("ids cannot escape the workspace or shadow its folders", () => {
  for (const id of ["../x", "a/b", "", ".cache", "Demo", "reviews", "systems", "runtime"]) assert.throws(() => assertId(id), /Invalid id/);
  assert.equal(assertId("refund-desk"), "refund-desk");
});

test("info files are validated with clear instructions", () => {
  assert.deepEqual(infoProblems(info(), "demo"), []);
  const problems = infoProblems(info({ name: "", pages: [{ id: "home", title: "Home" }, { id: "home", title: "Again" }], missing: [{ name: "Calendar" }] }), "demo").join("\n");
  assert.match(problems, /"name" is required/);
  assert.match(problems, /"home" is used twice/);
  assert.match(problems, /must link two listed pages/);
  assert.match(problems, /needs "name" and "note"/);
});

test("sizes, the window and light-only states are checked, and old files need none of them", () => {
  const mac = { id: "demo", name: "Demo", platform: "swiftui-mac", system: "apple-mac", pages: [{ id: "home", title: "Home", states: [{ id: "empty", title: "Empty" }] }], flow: [], missing: [] };
  const problems = (/** @type {object} */ more) => infoProblems({ ...mac, ...more }, "demo");
  assert.deepEqual(problems({}), []);
  assert.deepEqual(problems({ window: "1000x700", sizes: ["1000x700", "1920x1080"], pages: [{ id: "home", title: "Home", states: [{ id: "empty", title: "Empty", lightOnly: true }] }] }), []);
  for (const sizes of ["1000x700", [], ["1000 x 700"], [[1000, 700]], ["1000x70"], ["1", "2"], ["600x500", "601x500", "602x500", "603x500", "604x500"]]) assert.match(problems({ sizes }).join(), /^"sizes" must list 1 to 4 further sizes in points, written "WIDTHxHEIGHT", such as "1000x700"$/, JSON.stringify(sizes));
  assert.match(problems({ sizes: ["1000x700", "1000x700"] }).join(), /lists the same size twice/);
  for (const window of [{ width: 1000 }, "large", "1000"]) assert.match(problems({ window }).join(), /^"window" must be the size the app opens with/);
  assert.match(problems({ pages: [{ id: "home", title: "Home", lightOnly: true }] }).join(), /"lightOnly" is for states/);
  assert.match(problems({ pages: [{ id: "home", title: "Home", states: [{ id: "empty", title: "Empty", lightOnly: "yes" }] }] }).join(), /state "empty": "lightOnly" must be true or false/);
});

test("the revision follows sources and ignores generated output", (t) => {
  const ws = makeWorkspace(t);
  const before = revisionOf(ws, "demo");
  markChecked(ws, "demo");
  fs.mkdirSync(path.join(ws.dir, "demo", "screens"));
  fs.writeFileSync(path.join(ws.dir, "demo", "screens", "home.png"), "x");
  assert.equal(revisionOf(ws, "demo"), before);
  edit(ws, "export default { changed: true };\n");
  assert.notEqual(revisionOf(ws, "demo"), before);
});

test("a full review round keeps every comment", (t) => {
  const ws = makeWorkspace(t);
  const status = () => statusOf(readHistory(ws, "demo"), revisionOf(ws, "demo"));
  assert.equal(status(), "pending");
  assert.throws(() => addReview(ws, "demo", { verdict: "changes", comments: [], revision: revisionOf(ws, "demo") }), /what should change/);
  addReview(ws, "demo", { verdict: "changes", revision: revisionOf(ws, "demo"), comments: [{ page: null, text: "Too long" }, { page: "home", text: "Bigger title" }] });
  assert.equal(status(), "changes");

  assert.throws(() => resubmit(ws, "demo", "Done"), /has not changed/);
  edit(ws, "export default { v: 2 };\n");
  assert.equal(status(), "changes", "editing alone does not answer a review");
  assert.throws(() => resubmit(ws, "demo", "Done"), /Run "check demo" first/);
  markChecked(ws, "demo");
  assert.throws(() => resubmit(ws, "demo", " "), /what changed/);
  resubmit(ws, "demo", "Shorter, bigger title");
  assert.equal(status(), "pending");

  addReview(ws, "demo", { verdict: "approved", comments: [], revision: revisionOf(ws, "demo") });
  assert.equal(status(), "approved");
  const history = readHistory(ws, "demo");
  assert.deepEqual(history.map((entry) => entry.type), ["review", "revision", "review"]);
  assert.equal(history[0].type === "review" && history[0].comments[1].text, "Bigger title");

  // An approval covers what was approved, not later edits.
  edit(ws, "export default { v: 3 };\n");
  assert.equal(status(), "pending");
});

test("a comment can be about one state of a page", (t) => {
  const ws = makeWorkspace(t, { pages: [{ id: "home", title: "Home", states: [{ id: "empty", title: "Empty" }] }, { id: "detail", title: "Detail" }] });
  const send = (/** @type {any} */ comment) => addReview(ws, "demo", { verdict: "changes", revision: revisionOf(ws, "demo"), comments: [comment] });
  assert.throws(() => send({ page: "detail", state: "empty", text: "x" }), /state/);
  for (const set of ["dark-small", "../demo", 1]) assert.throws(() => send({ page: "home", set, text: "x" }), /unknown look/);
  send({ page: "home", state: "empty", text: "Say what to do next" });
  assert.deepEqual(readHistory(ws, "demo").flatMap((e) => (e.type === "review" ? e.comments : [])), [{ page: "home", state: "empty", text: "Say what to do next" }]);
});

test("comments survive deleting and regenerating the prototype", (t) => {
  const ws = makeWorkspace(t);
  addReview(ws, "demo", { verdict: "changes", revision: revisionOf(ws, "demo"), comments: [{ page: null, text: "Keep me" }] });
  fs.rmSync(path.join(ws.dir, "demo"), { recursive: true });
  fs.mkdirSync(path.join(ws.dir, "demo"));
  fs.writeFileSync(path.join(ws.dir, "demo", "prototype.json"), JSON.stringify(info({ name: "Second try" })));
  assert.equal(readPrototype(ws, "demo").name, "Second try");
  assert.match(JSON.stringify(readHistory(ws, "demo")), /Keep me/);
});

test("a damaged review file is reported, never overwritten", (t) => {
  const ws = makeWorkspace(t);
  const file = path.join(ws.dir, "reviews", "demo.json");
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, "{ broken");
  assert.throws(() => addReview(ws, "demo", { verdict: "approved", comments: [], revision: revisionOf(ws, "demo") }), /damaged/);
  assert.equal(fs.readFileSync(file, "utf8"), "{ broken");
});

test("unsupported platforms are refused, not imitated", () => {
  assert.throws(() => runnerFor("Compose"), /not supported yet/);
  assert.throws(() => runnerFor("desktop"), /Unknown platform/);
  assert.ok(runnerFor("web") === runnerFor("mobile"));
  assert.ok(runnerFor("web").preview, "web pages are previewed live");
  assert.equal(runnerFor("swiftui").preview, undefined, "SwiftUI is reviewed through screenshots");
});

test("project aliases are read through references, extends and comments", (t) => {
  const { project } = makeWorkspace(t);
  const write = (/** @type {string} */ name, /** @type {string} */ text) => fs.writeFileSync(path.join(project, name), text);
  write("tsconfig.json", '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }');
  write("tsconfig.app.json", '{ "extends": "./tsconfig.base.json", // app\n "compilerOptions": { "paths": { "@/*": ["./src/*"], }, }, }');
  write("tsconfig.base.json", '{ "compilerOptions": { "baseUrl": ".", "paths": { "#ui": ["src/ui/index.ts"] } } }');
  assert.deepEqual(hostTsconfig(project).paths, { "#ui": [path.join(project, "src/ui/index.ts")], "@/*": [path.join(project, "src/*")] });
});

test("alias patterns map both ways", () => {
  assert.equal(matchPattern("@/*", "@/components/ui/button"), "components/ui/button");
  assert.equal(matchPattern("#ui", "#ui"), "");
  assert.equal(matchPattern("@/*", "react"), null);
  const paths = { "@/*": ["/app/src/*"], "@ui/*": ["/app/src/components/ui/*"] };
  assert.equal(importPath(paths, "/app/src/components/ui/button.tsx"), "@ui/button");
  assert.equal(importPath(paths, "/app/src/components/index.ts"), "@/components");
  assert.equal(importPath(paths, "/elsewhere/x.ts"), null);
});

test("the runtime alias is always present", (t) => {
  const ws = makeWorkspace(t);
  assert.ok(aliases(ws, { id: "none", name: "", platform: "web", kind: "public", sources: [], allow: [], paths: {}, styles: [] })["@prototype/runtime"]);
});

test("the project's own components are recommended first", async (t) => {
  const ws = makeWorkspace(t);
  fs.writeFileSync(path.join(ws.project, "package.json"), JSON.stringify({ dependencies: { react: "19", antd: "5" } }));
  fs.mkdirSync(path.join(ws.project, "src/components"), { recursive: true });
  fs.writeFileSync(path.join(ws.project, "src/components/button.tsx"), "");
  const options = await discoverSystems(ws);
  assert.deepEqual(options.filter((o) => o.recommended).map((o) => o.platform), ["web", "mobile"]);
  assert.match(options.find((o) => o.recommended)?.command ?? "", /find --platform web/);
  assert.match(options.find((o) => o.recommended)?.note ?? "", /1 component files in src\/components$/);
  assert.ok(options.some((o) => o.command.includes("--package antd")));
});

test("the workspace is found from a subfolder, but not outside the repository", (t) => {
  const ws = makeWorkspace(t);
  const sub = path.join(ws.project, "src/deep");
  fs.mkdirSync(sub, { recursive: true });
  assert.equal(findProject(sub), ws.project);
  const nested = path.join(ws.project, "vendor/repo");
  fs.mkdirSync(path.join(nested, ".git"), { recursive: true });
  assert.equal(findProject(nested), nested);
});
