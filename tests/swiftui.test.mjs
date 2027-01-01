// The parts of the SwiftUI runner that work without Xcode.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { addUnrecorded, setsOf as phoneSets } from "../skills/design-prototype/scripts/runners/swiftui/iphone-walk.mjs";
import { compileErrors } from "../skills/design-prototype/scripts/runners/swiftui/build.mjs";
import { conditionsOf, handmade } from "../skills/design-prototype/scripts/runners/swiftui/checker.mjs";
import { moved, setsOf as macSets } from "../skills/design-prototype/scripts/runners/swiftui/mac-walk.mjs";
import { parseInterface } from "../skills/design-prototype/scripts/runners/swiftui/sdk.mjs";
import { codeOnly } from "../skills/design-prototype/scripts/runners/swiftui/source.mjs";
import { unavailable } from "../skills/design-prototype/scripts/runners/swiftui/tools.mjs";
import { modulesIn, whyNot } from "../skills/design-prototype/scripts/runners/swiftui/packages.mjs";
import { failurePictures, publish, unreached } from "../skills/design-prototype/scripts/runners/swiftui/walk.mjs";
import { makeWorkspace } from "./helpers.mjs";

test("SDK text that cannot be understood is an error, not a short list", () => {
  assert.throws(() => parseInterface(""), /Could not read Apple's component list.*found 0 views/);
  assert.throws(() => parseInterface("public struct Button<Label> : SwiftUICore.View {\n  public init(action: () -> Swift.Void)\n}\n"), /do not work from memory/);
});

test("compiler messages become findings, once each", () => {
  const line = "/p/Pages/Home.swift:12:9: error: cannot find 'FancyCard' in scope";
  assert.deepEqual(compileErrors(`note: x\n${line}\n${line}\n/p/A.swift:3:1: warning: unused\n`), [{ file: "/p/Pages/Home.swift", line: 12, message: "cannot find 'FancyCard' in scope" }]);
});

test("comments and strings do not count as code, and lines stay in place", () => {
  const code = codeOnly('// .onTapGesture\nText("Circle()") /* Path\n */ .font(.body)\n');
  assert.doesNotMatch(code, /onTapGesture|Circle|Path/);
  assert.equal(code.split("\n").length, 4);
  assert.match(code, /\.font\(\.body\)/);
});

test("without Xcode there is one clear message", { skip: process.platform === "darwin" && "this is a Mac" }, () => {
  assert.equal(unavailable(), "SwiftUI prototypes need a Mac with Xcode; this is not a Mac. Web and mobile prototypes work without it.");
});

test("every action a Mac walk records has a label on the page, in both languages", () => {
  const template = new URL("../skills/design-prototype/template/", import.meta.url);
  const kinds = [...fs.readFileSync(new URL("swiftui/mac/MacWalk.swift", template), "utf8").matchAll(/"kind": "(\w+)"/g)].map((m) => m[1]);
  assert.ok(kinds.length > 6);
  const steps = [...fs.readFileSync(new URL("collection/strings.js", template), "utf8").matchAll(/ {2}step: \{([\s\S]*?)\n {2}\}/g)].map((m) => m[1]);
  assert.equal(steps.length, 2);
  // A tap has a place on the picture instead of a button.
  for (const kind of new Set(kinds)) if (kind !== "tap") for (const step of steps) assert.match(step, new RegExp(`^ {4}${kind}: `, "m"), kind);
});

test("a gesture is only suspicious when the walk does not use it, or when it plays a control", () => {
  const found = (/** @type {string} */ page, /** @type {string} */ walk) => handmade(walk).filter(([pattern]) => pattern.test(page)).map(([, message]) => message);
  const drag = 'try walk.drag("Pottery class", to: "Thu 15")';
  assert.deepEqual(found("block.gesture(DragGesture(minimumDistance: 4))", drag), []);
  assert.deepEqual(found("LongPressGesture(minimumDuration: 0.3).sequenced(before: DragGesture())", drag), []);
  assert.match(found("knob.gesture(DragGesture())", 'try walk.click("Save") // walk.drag("x", to: "y")').join(), /^Nothing in Walk\.swift drags this/);
  assert.deepEqual(found("Text(name).onTapGesture(count: 2) { }", 'try walk.doubleClick("Stamp")'), []);
  assert.match(found("Text(name).onTapGesture(count: 2) { }", drag).join(), /^Nothing in Walk\.swift double-clicks this/);
  assert.equal(found("a.gesture(TapGesture().onEnded { })", drag).length, 1);
  // A slider or a button drawn by hand stays one, even if the walk drags it.
  for (const page of ["DragGesture(minimumDistance: 0)", "DragGesture(minimumDistance: 0.0, coordinateSpace: .local)"]) assert.match(found(page, drag).join(), /^A drag gesture that begins without a movement/);
  assert.deepEqual(found("DragGesture(minimumDistance: 0.5)", drag), []);
  for (const page of ["LongPressGesture().onEnded { _ in }", "row.onLongPressGesture { }", "Text(name).onTapGesture { }"]) assert.equal(found(page, drag).length, 1, page);
});

test("a package that cannot be used on the Mac says why in plain words", (t) => {
  const ws = makeWorkspace(t);
  assert.equal(whyNot(ws, { errors: [], out: "x.swift:1:8: error: no such module 'UIKit'" }), "its code needs UIKit, so it works on iPhone only");
  const file = path.join(ws.project, "Kit/Card.swift");
  assert.equal(whyNot(ws, { errors: [{ file, line: 7, message: "'navigationBarTitleDisplayMode' is unavailable in macOS" }], out: "" }), "it uses navigationBarTitleDisplayMode, which the Mac does not have, so it works on iPhone only (Kit/Card.swift:7)");
});

test("a walk becomes a clickable graph in which equal screens are one", (t) => {
  const { project } = makeWorkspace(t);
  const [from, to] = [path.join(project, "from"), path.join(project, "to")];
  fs.mkdirSync(from);
  // The pictures: list, item, and a moment in between. Going back shows the list again.
  ["list", "item", "", "typing"].forEach((look, i) => look && fs.writeFileSync(path.join(from, `00${i}.png`), look));
  const tap = (/** @type {string} */ label) => ({ kind: /** @type {const} */ ("tap"), label, frame: /** @type {[number, number, number, number]} */ ([0, 0, 10, 10]) });
  const { screens } = publish({ size: [402, 874], brightness: 1, screens: [
    { shot: "000.png", page: "list", named: true, starts: true, key: "0", action: tap("Item") },
    { shot: "001.png", page: "item", named: true, key: "1", action: tap("Back") },
    { shot: "000.png", page: "list", key: "2", action: { kind: "type", label: "abc" } },
    { shot: "003.png", page: "list", key: "3" },
  ] }, from, to);
  assert.deepEqual(screens.map((s) => [s.image, s.keys, s.actions.map((a) => [a.label, a.to])]), [
    ["list", ["0", "2"], [["Item", 1], ["abc", 2]]],
    ["item", ["1"], [["Back", 0]]],
    ["steps/003", ["3"], []],
  ]);
  assert.deepEqual(fs.readdirSync(to).sort(), ["item.png", "list.png", "steps"]);
});

test("a failure that only xcodebuild noticed is an error; an unfinished set is not", () => {
  const recording = (/** @type {object} */ extra = {}) => /** @type {any} */ ({ size: [402, 874], brightness: 1, screens: [], ...extra });
  const failed = (/** @type {string} */ name) => `/p/Walk.swift:7: error: -[Walk.PrototypeWalk ${name}] : failed - too late\nTest Case '-[Walk.PrototypeWalk ${name}]' failed (5.0 seconds).\n`;
  const errors = (/** @type {[any, any][]} */ list, /** @type {any[]} */ wanted, /** @type {number | null} */ code, /** @type {string} */ out) => {
    const recordings = new Map(list);
    addUnrecorded(recordings, wanted, code, out);
    return [...recordings].map(([set, r]) => [set, (r.errors ?? []).map((/** @type {any} */ e) => `${e.file}:${e.line} ${e.message}`)]);
  };
  const both = () => /** @type {[any, any][]} */ ([["light", recording()], ["dark", recording()]]);
  assert.deepEqual(errors(both(), ["light", "dark"], 65, failed("test2Dark")), [["light", []], ["dark", ["/p/Walk.swift:7 failed - too late"]]]);
  assert.deepEqual(errors(both(), ["light", "dark"], 65, "** TEST EXECUTE FAILED **\n"), [["light", [":0 xcodebuild says that the walk failed:\n** TEST EXECUTE FAILED **"]], ["dark", []]]);
  assert.deepEqual(errors(both(), ["light", "dark"], 0, ""), [["light", []], ["dark", []]]);
  // The simulator stopped in dark mode: that set is walked again, and light mode was fine.
  assert.deepEqual(errors([["light", recording()]], ["light", "dark"], 65, failed("test2Dark")), [["light", []]]);
  // What the walk recorded itself is not said twice.
  const own = { message: "never saw it", file: "", line: 0 };
  assert.deepEqual(errors([["light", recording({ errors: [own] })]], ["light"], 65, failed("test1Light")), [["light", [":0 never saw it"]]]);
});

/** @returns {import("../skills/design-prototype/scripts/lib/workspace.mjs").Prototype} */
const garden = (more = {}) => ({ id: "garden", name: "Garden", platform: "swiftui", system: "apple", pages: [{ id: "list", title: "List", states: [{ id: "empty", title: "Empty", lightOnly: true }, { id: "search", title: "Searching" }] }], flow: [], missing: [], ...more });

test("further sizes add sets of their own, and without any the sets are those of older versions", () => {
  assert.deepEqual(phoneSets(garden()), ["light", "dark", "large"]);
  assert.deepEqual(phoneSets(garden({ sizes: ["375x667"] })), ["light", "dark", "large", "light-375x667", "dark-375x667", "large-375x667"]);
  assert.deepEqual(macSets(garden()), ["light-small", "dark-small", "light-large", "dark-large"]);
  assert.deepEqual(macSets(garden({ sizes: ["1000x700"] })).slice(4), ["light-1000x700", "dark-1000x700"]);
});

test("a state marked as light only is demanded in light, in every size, and nowhere else", () => {
  const walked = (/** @type {Record<string, string[]>} */ sets) => new Map(Object.entries(sets).map(([set, names]) => [set, { size: /** @type {[number, number]} */ ([1, 1]), brightness: 1, screens: names.map((name) => ({ shot: "", key: "", named: true, page: "list", ...(name ? { state: name } : {}) })) }]));
  const every = ["", "empty", "search"], others = ["", "search"];
  assert.deepEqual(unreached(garden(), walked({ light: every, dark: others, large: others, "light-375x667": every, "dark-375x667": others })), { errors: [], warnings: [] });
  const messages = (/** @type {Record<string, string[]>} */ sets) => unreached(garden(), walked(sets)).errors.map((e) => e.message).join();
  assert.match(messages({ light: every, dark: others, "light-375x667": others }), /^\[light-375x667\] Walk\.swift never recorded state "empty"/);
  assert.match(messages({ light: every, dark: [""] }), /^\[dark\] Walk\.swift never recorded state "search"/);
  // Taken all the same: nothing is wrong with the pictures, but it saves no time.
  const { errors, warnings } = unreached(garden(), walked({ light: every, dark: every }));
  assert.deepEqual(errors, []);
  assert.match(warnings[0].message, /list\/empty\. Put that path into: if walk\.look == "light"/);
});

test("Menus.swift is used once, and an older prototype with that name keeps working", () => {
  const menus = "struct Menus: Commands { var body: some Commands { EmptyCommands() } }";
  assert.deepEqual(conditionsOf(["struct Flow: View {}"]), []);
  assert.deepEqual(conditionsOf([menus]), ["PROTOTYPE_MENUS"]);
  assert.deepEqual(conditionsOf(["struct Windows: Scene {}", menus]), ["PROTOTYPE_WINDOWS", "PROTOTYPE_MENUS"]);
  assert.deepEqual(conditionsOf(["struct Windows: Scene { var body: some Scene { Settings {}.commands { Menus() } } }", menus]), ["PROTOTYPE_WINDOWS"]);
  assert.deepEqual(conditionsOf(["struct Menus: View {}"]), []);
});

test("what was clicked moves with a picture that grew for a popover", () => {
  assert.deepEqual(moved({ kind: "tap", label: "Apply", frame: [-120, 40, 60, 20] }, [200, 10, 0, 90]), { kind: "tap", label: "Apply", frame: [80, 50, 60, 20] });
  assert.deepEqual(moved({ kind: "drag", label: "Rent", frame: [1, 2, 3, 4], end: [5, 6] }, [10, 20, 0, 0]).end, [15, 26]);
  assert.deepEqual(moved({ kind: "shortcut", label: "N" }, [10, 20, 0, 0]), { kind: "shortcut", label: "N" });
});

test("a failed step names its picture, and both if the walk scrolled away from where the step began", () => {
  assert.equal(failurePictures(undefined, undefined), "");
  assert.equal(failurePictures("/walk/light/_failed.png", undefined), "\n    Screenshot: /walk/light/_failed.png");
  assert.equal(failurePictures("/walk/light/_failed.png", "/walk/light/_before.png"), "\n    Screenshot as the step began, before the walk scrolled: /walk/light/_before.png\n    Screenshot when it gave up, after scrolling: /walk/light/_failed.png");
});

test("a package that failed to build leaves an empty module behind, which is not read", (t) => {
  const products = fs.mkdtempSync(path.join(os.tmpdir(), "proto-modules-"));
  t.after(() => fs.rmSync(products, { recursive: true, force: true }));
  for (const file of ["GardenKit.swiftmodule/arm64-apple-macos.swiftmodule", "TouchKit.swiftmodule/Project/arm64-apple-macos.swiftsourceinfo", "OldKit.swiftmodule", "Assets.car"]) {
    fs.mkdirSync(path.dirname(path.join(products, file)), { recursive: true });
    fs.writeFileSync(path.join(products, file), "");
  }
  assert.deepEqual(modulesIn(products), ["GardenKit", "OldKit"]);
});
