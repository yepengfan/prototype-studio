// The parts of the SwiftUI runner that work without Xcode.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { compileErrors } from "../skills/design-prototype/scripts/runners/swiftui/build.mjs";
import { parseInterface } from "../skills/design-prototype/scripts/runners/swiftui/sdk.mjs";
import { codeOnly } from "../skills/design-prototype/scripts/runners/swiftui/source.mjs";
import { unavailable } from "../skills/design-prototype/scripts/runners/swiftui/tools.mjs";
import { publish } from "../skills/design-prototype/scripts/runners/swiftui/walk.mjs";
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
