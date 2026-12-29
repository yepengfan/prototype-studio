import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { changesSince, chosenNames, describeFound, readChoice, saveChoice, unconfirmed } from "../skills/design-prototype/scripts/lib/choices.mjs";
import { makeWorkspace } from "./helpers.mjs";

/** @type {import("../skills/design-prototype/scripts/lib/workspace.mjs").System} */
const system = { id: "project", name: "Shop components", platform: "web", kind: "project", sources: [], allow: [], paths: {}, styles: [], confirm: true };
const component = (/** @type {string} */ name, extra = {}) => ({ name, from: "~/ui", params: "  label", ...extra });
const found = [component("Button"), component("Panel"), component("Feed", { problem: "needs the app's data (fetch)" }), component("Inner", { problem: "not public", impossible: true })];

test("nothing may be used before the user chose, except in systems from before 0.2.0", (t) => {
  const ws = makeWorkspace(t);
  assert.equal(unconfirmed(ws, system), true);
  assert.deepEqual(chosenNames(ws, system), new Set());
  const old = { ...system, confirm: undefined };
  assert.equal(unconfirmed(ws, old), false);
  assert.equal(chosenNames(ws, old), null);
});

test("the choice is saved once and compared with the source afterwards", (t) => {
  const ws = makeWorkspace(t);
  assert.throws(() => saveChoice(ws, system, found, { names: [] }), /Say what the user chose/);
  assert.throws(() => saveChoice(ws, system, found, { names: ["Card"] }), /"Card" is not one of the project's components/);
  assert.throws(() => saveChoice(ws, system, found, { names: ["Inner"] }), /"Inner" cannot be used: not public/);
  assert.deepEqual(saveChoice(ws, system, found, { names: ["Button"] }), { use: ["Button"], leave: ["Panel"] });
  assert.equal(unconfirmed(ws, system), false);
  assert.equal(changesSince(found, readChoice(ws, "project"), "project"), "");

  // The project gains Card and loses Button.
  const later = [component("Card"), ...found.slice(1)];
  const changes = changesSince(later, readChoice(ws, "project"), "project");
  assert.match(changes, /New in the project, not usable until the user says yes: Card\./);
  assert.match(changes, /no longer in the project: Button/);
  assert.match(describeFound(system, later, readChoice(ws, "project")), /\[new\] +Card[\s\S]*\[left out\] +Panel/);
  assert.deepEqual(saveChoice(ws, system, later, { names: [], none: true }), { use: [], leave: ["Card", "Panel"] });
  // A component with a reason against it is the user's call, by name only.
  assert.deepEqual(saveChoice(ws, system, later, { names: [], all: true }).use, ["Card", "Panel"]);
  assert.deepEqual(saveChoice(ws, system, later, { names: ["Feed"], remove: ["Card"] }), { use: ["Feed", "Panel"], leave: ["Card"] });
});

test("a damaged choice is reported, not asked again", (t) => {
  const ws = makeWorkspace(t);
  saveChoice(ws, system, found, { names: [], all: true });
  fs.writeFileSync(path.join(ws.dir, "systems/project/choice.json"), "<<<<<<< HEAD");
  assert.throws(() => readChoice(ws, "project"), /is damaged/);
});
