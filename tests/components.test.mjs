// New components without a browser or Xcode: what is declared, what is on disk, what
// reached the project, and that nothing changes for prototypes without them.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { allowApproved, readChoice } from "../skills/design-prototype/scripts/lib/choices.mjs";
import { describeKnown, hashOf, isHere, knownComponents, nameClashes, placeOf, placeProblems, saveAdded } from "../skills/design-prototype/scripts/lib/components.mjs";
import { compareParameters } from "../skills/design-prototype/scripts/lib/handover.mjs";
import { toHandOver } from "../skills/design-prototype/scripts/lib/report.mjs";
import { addReview, readHistory, statusOf } from "../skills/design-prototype/scripts/lib/reviews.mjs";
import { readCollection } from "../skills/design-prototype/scripts/lib/server.mjs";
import { markChecked, readPrototype, revisionOf, viewsOf, workspaceAt, writeJson } from "../skills/design-prototype/scripts/lib/workspace.mjs";
import { ownComponents, readProblems, samplesList } from "../skills/design-prototype/scripts/runners/swiftui/new-components.mjs";
import { parametersIn } from "../skills/design-prototype/scripts/runners/swiftui/source.mjs";
import { publish, seenIn, unreached } from "../skills/design-prototype/scripts/runners/swiftui/walk.mjs";
import { info as demo, makeWorkspace } from "./helpers.mjs";

/** @typedef {import("../skills/design-prototype/scripts/lib/workspace.mjs").Workspace} Workspace */

const stars = { name: "RatingStars", title: "Rating", why: "Nothing shows a rating.", closest: null, howTo: ["Click a star"] };
const write = (/** @type {Workspace} */ ws, /** @type {string} */ file, /** @type {string} */ text) => {
  const at = path.join(ws.dir, file);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, text);
};
/** A prototype with one new component and its samples. */
const addStars = (/** @type {Workspace} */ ws, id = "demo", code = "export const RatingStars = () => null;\n") => {
  write(ws, `${id}/prototype.json`, JSON.stringify(demo({ id, components: [stars] })));
  write(ws, `${id}/components/RatingStars/RatingStars.tsx`, code);
  write(ws, `${id}/components/RatingStars/RatingStars.samples.tsx`, "export default () => null;\n");
  return readPrototype(ws, id);
};
const approve = (/** @type {Workspace} */ ws, id = "demo") => {
  markChecked(ws, id);
  addReview(ws, id, { verdict: "approved", comments: [], revision: revisionOf(ws, id) });
};
const status = (/** @type {Workspace} */ ws) => statusOf(readHistory(ws, "demo"), revisionOf(ws, "demo"));

test("a prototype from 0.3.5 keeps its revision, its approval and its own folder of components", (t) => {
  const ws = makeWorkspace(t);
  write(ws, "demo/prototype.json", JSON.stringify({ id: "demo", name: "Demo", platform: "web", system: "shadcn", pages: [{ id: "home", title: "Home" }], flow: [], missing: [{ name: "Timeline", note: "A list instead." }], checked: { at: "2026-12-30T10:00:00.000Z", revision: "old" } }, null, 2));
  write(ws, "demo/components/Chip/Chip.tsx", "export const Chip = () => null;\n");
  // What 0.3.5 computed for exactly these files. Another number would take back every approval there is.
  assert.equal(revisionOf(ws, "demo"), "c85900000c0202c9");
  write(ws, "reviews/demo.json", JSON.stringify({ history: [{ type: "review", verdict: "approved", at: "2026-12-30T10:05:00.000Z", revision: "c85900000c0202c9", comments: [] }] }));
  assert.equal(status(ws), "approved");
  const info = readPrototype(ws, "demo");
  assert.deepEqual(placeProblems(ws, info), []);
  assert.deepEqual(viewsOf(info), info.pages);
  assert.deepEqual(toHandOver(ws, ["demo"]), []);
});

test("a declaration and its files are compared in both directions", (t) => {
  const ws = makeWorkspace(t, { components: [stars] });
  const problems = () => placeProblems(ws, readPrototype(ws, "demo")).join("\n");
  assert.match(problems(), /declares the new component "RatingStars", but components\/RatingStars\/RatingStars\.tsx does not exist/);
  write(ws, "demo/components/RatingStars/RatingStars.tsx", "x");
  assert.match(problems(), /has no samples\. Write components\/RatingStars\/RatingStars\.samples\.tsx/);
  write(ws, "demo/components/RatingStars/RatingStars.samples.tsx", "x");
  assert.equal(problems(), "");
  write(ws, "demo/prototype.json", JSON.stringify(demo()));
  assert.match(problems(), /components\/RatingStars is a new component that prototype\.json does not declare/);
});

test("a wrong declaration says what belongs there", (t) => {
  for (const [wrong, reason] of /** @type {[Record<string, unknown>, RegExp][]} */ ([
    [{ name: "../x" }, /name/],
    [{ name: "rating" }, /name/],
    [{ why: "" }, /why/],
    [{ title: "x".repeat(61) }, /title/],
    [{ closest: undefined }, /closest/],
    [{ howTo: ["a", "b", "c", "d"] }, /howTo/],
  ])) {
    const ws = makeWorkspace(t, { components: [{ ...stars, ...wrong }] });
    assert.throws(() => readPrototype(ws, "demo"), reason, JSON.stringify(wrong));
  }
  const twice = makeWorkspace(t, { components: [stars, stars] });
  assert.throws(() => readPrototype(twice, "demo"), /RatingStars/);
});

test("a comment can be about a component, asks for changes like any other, and the approval starts the hand-over", (t) => {
  const ws = makeWorkspace(t);
  addStars(ws);
  markChecked(ws, "demo");
  const revision = revisionOf(ws, "demo");
  assert.throws(() => addReview(ws, "demo", { verdict: "changes", revision, comments: [{ page: "+Other", text: "Bigger" }] }), /page/);
  addReview(ws, "demo", { verdict: "changes", revision, comments: [{ page: "+RatingStars", text: "Bigger" }] });
  assert.equal(status(ws), "changes");
  assert.deepEqual(toHandOver(ws, ["demo"]), []);
  approve(ws);
  assert.equal(toHandOver(ws, ["demo"]).length, 1);
  const [shown] = readCollection(ws).prototypes;
  assert.equal(shown.components?.[0].added, null);
  // In the project: nothing left to hand over, and the approval is the same one.
  write(ws, "../src/stars.tsx", "export function Stars() {}\n");
  saveAdded(ws, { name: "RatingStars", prototype: "demo", hash: hashOf(ws, readPrototype(ws, "demo"), "RatingStars"), as: "Stars", file: "src/stars.tsx", at: "2027-01-01T00:00:00.000Z" });
  assert.deepEqual(toHandOver(ws, ["demo"]), []);
  assert.equal(status(ws), "approved");
});

test("the page only says that a component is in the project when it is on the main branch", (t) => {
  const ws = makeWorkspace(t);
  addStars(ws);
  const git = (/** @type {string[]} */ ...args) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@localhost", ...args], { cwd: ws.project, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const added = { name: "RatingStars", prototype: "demo", hash: "x", as: "Stars", file: "src/stars.tsx", at: "" };
  // The answer is kept for two seconds, by name, so every look here asks for another one.
  let n = 0;
  const place = () => placeOf(ws, { ...added, file: `src/${"./".repeat(n++)}stars.tsx` });
  assert.deepEqual(place(), { state: "gone" });
  write(ws, "../src/stars.tsx", "export function Stars() {}\n");
  assert.deepEqual(place(), { state: "here" });

  fs.rmSync(path.join(ws.project, "src"), { recursive: true });
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "start");
  git("checkout", "-q", "-b", "add-stars");
  write(ws, "../src/stars.tsx", "export function Stars() {}\n");
  assert.deepEqual(place(), { state: "branch", main: "main", branch: "add-stars" });
  git("add", "src");
  git("commit", "-qm", "stars");
  assert.equal(place().state, "branch", "a commit on a branch is not merged");
  git("checkout", "-q", "main");
  assert.deepEqual(place(), { state: "gone", main: "main" }, "as after a refused pull request");
  git("merge", "-q", "add-stars");
  assert.equal(place().state, "merged");
  // Merged here, but not where everybody else looks.
  git("update-ref", "refs/remotes/origin/main", "HEAD~1");
  assert.equal(place().state, "branch");
});

test("two prototypes: a copy is the same component, another version is told", (t) => {
  const ws = makeWorkspace(t);
  addStars(ws);
  const second = addStars(ws, "other");
  assert.deepEqual(nameClashes(ws, second), []);
  assert.match(describeKnown(ws, "web"), /RatingStars \(Rating\), not approved yet: \.prototypes\/demo\/components\/RatingStars/);
  assert.equal(describeKnown(ws, "swiftui"), "");
  write(ws, "other/components/RatingStars/RatingStars.samples.tsx", "other samples");
  assert.deepEqual(nameClashes(ws, second), [], "samples are not the component");
  write(ws, "other/components/RatingStars/RatingStars.tsx", "export const RatingStars = () => 5;\n");
  approve(ws);
  assert.match(nameClashes(ws, second).join(), /The prototype "demo" has another new component "RatingStars", which the user has approved/);
  assert.equal(status(ws), "approved", "the second one does not touch the approval of the first");
});

test("the approval is the yes for the project's component, and says nothing about other new ones", (t) => {
  const ws = makeWorkspace(t);
  const system = { id: "project", name: "Project", kind: "project", platform: "web", sources: [], confirm: true };
  writeJson(path.join(ws.dir, "systems/project/system.json"), system);
  writeJson(path.join(ws.dir, "systems/project/choice.json"), { use: ["Panel"], leave: ["Chart"] });
  const before = readChoice(ws, "project");
  allowApproved(ws, /** @type {any} */ (system), "Stars");
  assert.deepEqual(readChoice(ws, "project"), { ...before, use: ["Panel", "Stars"] });
});

test("changed parameters are said in words", () => {
  assert.equal(compareParameters(["value: Int"], ["value: Int"]), undefined);
  assert.equal(compareParameters(["value: Int", "onChange: (Int) -> Void"], ["value?: Int", "onPick: (Int) -> Void"]), "onChange is gone, new: onPick: (Int) -> Void, value: Int is now Int and optional");
});

test("Swift parameters are read as a caller writes them", () => {
  const view = `struct Row<Tail: View>: View {
    enum Kind { case a, b }
    let title: String   // shown first
    var count: Int = 3
    var note: String?
    @Binding var on: Bool
    let onOpen: (String) -> Void
    @ViewBuilder let tail: () -> Tail
    @State private var open = false
    @Environment(\\.calendar) private var calendar
    private let hour = 44.0
    let fixed = 2
    var body: some View { let inner = 1; Text(title) }
    private var wide: Bool { true }
}`;
  assert.deepEqual(parametersIn(view, "Row"), ["title: String", "count?: Int", "note?: String?", "on: Binding<Bool>", "onOpen: (String) -> Void", "tail: () -> Tail"]);
  assert.deepEqual(parametersIn("public struct Gauge: View {\n  private let n: Int\n  public init(_ value: Int, in range: Range<Int> = 0..<5) { n = value }\n  public var body: some View { Text(\"\") }\n}", "Gauge"), ["_: Int", "in?: Range<Int>"]);
  assert.equal(parametersIn(view, "Other"), null);
});

const swift = (/** @type {import("node:test").TestContext} */ t, /** @type {Record<string, string>} */ files) => {
  const ws = makeWorkspace(t, { platform: "swiftui", system: "apple", components: [{ ...stars, name: "Bar" }] });
  const all = {
    "Flow.swift": 'import SwiftUI\nstruct Flow: View { var body: some View { Bar(value: 1).newComponent("Bar").prototypePage("home") } }\n',
    "Components/Bar/Bar.swift": "import SwiftUI\nstruct Bar: View {\n    let value: Int\n    var body: some View { Text(verbatim: \"\") }\n}\n",
    "Components/Bar/BarSamples.swift": 'import SwiftUI\nstruct BarSamples: View { var body: some View { Sample("Empty") { Bar(value: 0) }; Sample("Full") { Bar(value: 9) } } }\n',
    ...files,
  };
  for (const [file, text] of Object.entries(all)) write(ws, `demo/${file}`, text);
  const info = readPrototype(ws, "demo");
  const dir = path.join(ws.dir, "demo");
  return readProblems({ info, dir, own: ownComponents(ws, info), texts: new Map(Object.keys(all).map((file) => [path.join(dir, file), fs.readFileSync(path.join(dir, file), "utf8")])) }).map((e) => `${e.file ?? ""}:${e.line ?? ""} ${e.message}`);
};

test("a new SwiftUI component has parameters, samples, system colours and type, and roles for its gestures", (t) => {
  assert.deepEqual(swift(t, {}), []);
  const bar = (/** @type {string} */ body, parameters = "let value: Int") => ({ "Components/Bar/Bar.swift": `import SwiftUI\nstruct Bar: View {\n    ${parameters}\n    var body: some View {\n        ${body}\n    }\n}\n` });
  assert.match(swift(t, bar("Text(verbatim: \"\")", "@State private var on = false")).join(), /takes no parameters/);
  for (const fixed of ["Color(red: 1, green: 0, blue: 0)", "Color(.sRGB, red: 1, green: 0, blue: 0)", "Color(hex: 0x223344)", "Color(hue: 0.5, saturation: 1, brightness: 1)", "Color(white: 0.9)"]) assert.match(swift(t, bar(fixed)).join(), /^Components\/Bar\/Bar\.swift:5 This colour is fixed/, fixed);
  for (const fine of ["Color.red", "Color(.systemBackground)", 'Color("Leaf")', "Circle().fill(.tint).foregroundStyle(.white)"]) assert.deepEqual(swift(t, bar(fine)), [], fine);
  assert.match(swift(t, bar("Text(verbatim: \"\").font(.system(size: 12))")).join(), /fixed size/);
  assert.deepEqual(swift(t, bar("Text(verbatim: \"\").font(.system(.body, design: .rounded))")), []);
  for (const gesture of [".onTapGesture { }", ".gesture(DragGesture().onEnded { _ in })"]) {
    assert.match(swift(t, bar(`Circle()${gesture}`)).join(), /VoiceOver cannot use a gesture/, gesture);
    assert.deepEqual(swift(t, bar(`Circle()${gesture}.accessibilityAction(named: "Open") { }`)), [], gesture);
  }
  assert.match(swift(t, { "Components/Bar/BarSamples.swift": 'import SwiftUI\nstruct BarSamples: View { var body: some View { Sample("One") { Bar(value: 0) } } }\n' }).join(), /show one case\. Show it at least/);
  assert.match(swift(t, { "Components/Bar/BarSamples.swift": 'import SwiftUI\nstruct BarSamples: View { let x: Int; var body: some View { Sample("One") { Bar(value: 0) }; Sample("Two") { Bar(value: 0) } } }\n' }).join(), /must need no parameters/);
});

test("every use of a new SwiftUI component is marked, and every mark is declared", (t) => {
  const flow = (/** @type {string} */ body) => ({ "Flow.swift": `import SwiftUI\nstruct Flow: View { var body: some View { ${body} } }\n` });
  assert.match(swift(t, flow("Bar(value: 1)")).join(), /^Flow\.swift:2 Say where the new component shows: Bar\(\.\.\.\)\.newComponent\("Bar"\)/);
  assert.match(swift(t, flow('Bar(value: 1).newComponent("Bar"); Bar(value: 2)')).join(), /used 2 times and marked once/);
  assert.match(swift(t, flow("Text(verbatim: \"\")")).join(), /no page uses it/);
  assert.match(swift(t, flow('Bar(value: 1).newComponent("Bar"); Text("x").newComponent("Foo")')).join(), /declares no new component "Foo"/);
});

test("the samples of a new component are a picture of their own size, outside the flow", (t) => {
  const info = /** @type {any} */ (demo({ platform: "swiftui", components: [stars], flow: [], pages: [{ id: "home", title: "Home" }] }));
  const from = fs.mkdtempSync(path.join(makeWorkspace(t).project, "walk-"));
  for (const shot of ["000.png", "+RatingStars.png"]) fs.writeFileSync(path.join(from, shot), shot);
  /** @type {any} */
  const recording = { size: [402, 874], brightness: 1, screens: [
    { shot: "000.png", page: "home", named: true, key: "0", shows: ["RatingStars"] },
    { shot: "+RatingStars.png", page: "+RatingStars", named: true, key: "+RatingStars", size: [402, 1300] },
  ] };
  const { screens } = publish(recording, from, path.join(from, "out"));
  assert.deepEqual(screens[1], { image: "+RatingStars", page: "+RatingStars", size: [402, 1300], keys: ["+RatingStars"], actions: [] });
  assert.ok(fs.existsSync(path.join(from, "out/+RatingStars.png")));
  assert.deepEqual(unreached(info, new Map([["light", recording]])), { errors: [], warnings: [] });

  // One that is only a part of another shows where that does.
  const inner = path.join(from, "Inner.swift"), outer = path.join(from, "RatingStars.swift");
  fs.writeFileSync(inner, "struct Inner: View {}");
  fs.writeFileSync(outer, "struct RatingStars: View { var body: some View { Inner() } }");
  assert.deepEqual(seenIn(new Map([["light", recording]]), [{ name: "Inner", files: [inner] }, { name: "RatingStars", files: [outer] }, { name: "Lost", files: [] }]), { Inner: ["home"], RatingStars: ["home"] });
  assert.match(samplesList([{ name: "RatingStars" }]), /case "RatingStars": RatingStarsSamples\(\)/);
});

test("the example shop shows the whole way: approved as it is, and in the project", () => {
  const ws = workspaceAt(fileURLToPath(new URL("../examples/shop", import.meta.url)));
  // Anything changed in this prototype needs the way walked again: check, approve, handover --added.
  assert.equal(statusOf(readHistory(ws, "gift-box"), revisionOf(ws, "gift-box")), "approved");
  const [known] = knownComponents(ws);
  assert.equal(known.component.name, "QuantityStepper");
  assert.ok(known.added && isHere(ws, known.added));
  assert.equal(describeKnown(ws, "web"), "");
});
