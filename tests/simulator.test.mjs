// Which simulators the skill may delete. Xcode's tools are replaced by small stand-ins and the
// home folder by an empty one, so no real simulator is ever touched, and it runs anywhere.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";

const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "proto-simulator-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const [state, bin, home] = ["state.json", "bin", "home"].map((name) => path.join(root, name));
const NAME = "Notes phone";
const [OLD, NEW] = ["27-2", "27-3"].map((v) => `com.apple.CoreSimulator.SimRuntime.iOS-${v}`);

/** `xcrun` and `plutil` for the few calls made here. Every call is written down. */
const tools = {
  xcrun: `
    const s = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, "utf8"));
    const [first, command, ...rest] = process.argv.slice(2);
    if (first === "--sdk") { console.log("27.3"); process.exit(); }
    s.calls.push([command, ...rest].join(" "));
    if (command === "list") console.log(JSON.stringify(s[rest[0]]));
    if (command === "create") {
      const udid = "MADE-" + s.calls.length;
      (s.devices.devices[rest[2]] ??= []).push({ udid, name: rest[0], model: rest[1] });
      fs.mkdirSync(path.join(${JSON.stringify(home)}, "Library/Developer/CoreSimulator/Devices", udid), { recursive: true });
      console.log(udid);
    }
    if (command === "delete") for (const [id, list] of Object.entries(s.devices.devices)) s.devices.devices[id] = list.filter((d) => d.udid !== rest[0]);
    fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify(s));`,
  plutil: `
    const [what, at, , value, , last] = process.argv.slice(2);
    if (what === "-create") { fs.writeFileSync(process.argv[4], "{}"); process.exit(); }
    if (what === "-replace") {
      const file = process.argv[6];
      fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), [at]: value === "YES" }));
      process.exit();
    }
    const file = last;
    const found = at.split(".").reduce((o, key) => o?.[key], JSON.parse(fs.readFileSync(file, "utf8")));
    console.log(typeof found === "string" ? found : JSON.stringify(found));`,
};
fs.mkdirSync(bin);
for (const [name, code] of Object.entries(tools)) fs.writeFileSync(path.join(bin, name), `#!${process.execPath}\nconst fs = require("node:fs"), path = require("node:path");${code}\n`, { mode: 0o755 });

const phones = [["iPhone 18 Pro", 1206, 2622, 3], ["iPhone 17", 1206, 2622, 3], ["iPhone 17e", 1170, 2532, 3], ["iPhone SE (3rd generation)", 750, 1334, 2], ["iPhone SE (2nd generation)", 750, 1334, 2]].map(([name, width, height, scale]) => {
  const bundlePath = path.join(root, "models", String(name));
  fs.mkdirSync(path.join(bundlePath, "Contents/Resources"), { recursive: true });
  fs.writeFileSync(path.join(bundlePath, "Contents/Resources/capabilities.plist"), JSON.stringify({ capabilities: { ScreenDimensionsCapability: { "main-screen-width": width, "main-screen-height": height, "main-screen-scale": scale } } }));
  return { name, bundlePath, identifier: `type.${name}`, productFamily: "iPhone" };
});

Object.assign(process.env, { PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: home, PROTO_SIMULATOR_NAME: NAME });
const { adopt, deleteOurs, ensure, quietTips, simulatorUse } = await import("../skills/design-prototype/scripts/runners/swiftui/simulator.mjs");

const read = () => JSON.parse(fs.readFileSync(state, "utf8"));
const left = () => Object.values(read().devices.devices).flat().map((/** @type {any} */ d) => d.udid).sort();
const calls = () => read().calls.filter((/** @type {string} */ call) => !call.startsWith("list")).map((/** @type {string} */ call) => call.split(" ")[0]);
const folder = (/** @type {string} */ udid) => path.join(home, "Library/Developer/CoreSimulator/Devices", udid);

beforeEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.writeFileSync(state, JSON.stringify({ calls: [], devices: { devices: {} }, runtimes: { runtimes: [OLD, NEW].map((identifier) => ({ identifier, version: identifier.slice(-4).replace("-", "."), isAvailable: true, platform: "iOS", runtimeRoot: "/", supportedDeviceTypes: phones })) } }));
});

/** A simulator somebody else made. */
function theirs(/** @type {string} */ udid, runtime = OLD, name = NAME, /** @type {string[]} */ apps = []) {
  const s = read();
  (s.devices.devices[runtime] ??= []).push({ udid, name });
  fs.writeFileSync(state, JSON.stringify(s));
  fs.mkdirSync(folder(udid), { recursive: true });
  for (const [i, id] of apps.entries()) {
    const app = path.join(folder(udid), "data/Containers/Bundle/Application", String(i), "Some.app");
    fs.mkdirSync(app, { recursive: true });
    fs.writeFileSync(path.join(app, "Info.plist"), JSON.stringify({ CFBundleIdentifier: id }));
  }
}
/** Ours was made for an iOS that has been replaced since. */
function age(/** @type {string} */ udid) {
  const s = read();
  s.devices.devices[NEW] = s.devices.devices[NEW].filter((/** @type {any} */ d) => d.udid !== udid);
  (s.devices.devices[OLD] ??= []).push({ udid, name: NAME });
  fs.writeFileSync(state, JSON.stringify(s));
}

test("a simulator is made once, and again for a newer iOS", async () => {
  const first = await ensure();
  assert.equal(await ensure(), first);
  assert.deepEqual(calls(), ["create"]);
  age(first);
  const second = await ensure();
  assert.notEqual(second, first);
  assert.deepEqual([calls(), left()], [["create", "delete", "create"], [second]]);
});

test("a simulator the skill did not make stops everything before anything is changed", async () => {
  for (const runtime of [OLD, NEW]) {
    fs.rmSync(home, { recursive: true, force: true });
    const s = read();
    fs.writeFileSync(state, JSON.stringify({ ...s, devices: { devices: {} } }));
    theirs("THEIRS", runtime, NAME, ["com.example.notes", "local.design-prototype.app"]);
    await assert.rejects(ensure(), (/** @type {Error} */ error) => {
      assert.match(error.message, /nothing shows that the skill made it[^]*THEIRS[^]*other apps[^\n]*com\.example\.notes\n[^]*PROTO_SIMULATOR_NAME/);
      assert.doesNotMatch(error.message, /--adopt THEIRS/);
      return true;
    });
    assert.deepEqual([calls(), left()], [[], ["THEIRS"]]);
  }
});

test("also when an outdated one of our own lies beside it", async () => {
  const ours = await ensure();
  age(ours);
  theirs("THEIRS");
  await assert.rejects(ensure(), /THEIRS/);
  assert.deepEqual([calls(), left()], [["create"], [ours, "THEIRS"].sort()]);
});

test("a copy of our simulator is not ours", async () => {
  const ours = await ensure();
  theirs("COPY", NEW);
  fs.cpSync(folder(ours), folder("COPY"), { recursive: true });
  assert.equal(await ensure(), ours);
  await deleteOurs();
  assert.deepEqual(left(), ["COPY"]);
});

test("cleaning up deletes what the skill made, in every size, and nothing else", async () => {
  await ensure();
  await ensure("375x667");
  theirs("SAME-NAME", NEW);
  theirs("SAME-SIZE", NEW, `${NAME} 390x844`);
  theirs("LONGER", NEW, `${NAME} of mine`);
  const { count, others } = await simulatorUse();
  assert.equal(count, 2);
  assert.deepEqual(others.map((o) => /SAME-\w+/.exec(o)?.[0]), ["SAME-NAME", "SAME-SIZE"]);
  await deleteOurs();
  assert.deepEqual(left(), ["LONGER", "SAME-NAME", "SAME-SIZE"]);
  assert.equal(calls().filter((/** @type {string} */ c) => c === "delete").length, 2);
});

test("a simulator from before the marks is used once the user says it is the skill's, unless it holds other apps", async () => {
  theirs("OLDER", NEW, NAME, ["local.design-prototype.app", "local.design-prototype.walk.xctrunner"]);
  await assert.rejects(ensure(), /only the skill's own[^\n]*storage --adopt OLDER/);
  await assert.rejects(adopt("OTHER"), /has the id OTHER.*There is: .*OLDER/);
  assert.match(await adopt("OLDER"), /"Notes phone" \(iOS 27\.3, OLDER\)/);
  assert.equal(await ensure(), "OLDER");
  assert.deepEqual(calls(), []);
  theirs("USED", OLD, `${NAME} 375x667`, ["com.example.notes"]);
  await assert.rejects(adopt("USED"), /holds apps that are not the skill's: com\.example\.notes/);
  await deleteOurs();
  assert.deepEqual(left(), ["USED"]);
});

test("a further size gets the newest iPhone that has it, and a wrong one says which there are", async () => {
  const [usual, small] = [await ensure(), await ensure("375x667")];
  assert.notEqual(usual, small);
  assert.deepEqual(read().devices.devices[NEW].map((/** @type {any} */ d) => [d.name, d.model]), [[NAME, "type.iPhone 18 Pro"], [`${NAME} 375x667`, "type.iPhone SE (3rd generation)"]]);
  await assert.rejects(ensure("320x568"), /no iPhone with iOS 27\.3 has that many points\. There are: 375x667 \(iPhone SE \(3rd generation\)\), 390x844 \(iPhone 17e\)\.$/);
  await assert.rejects(ensure("402x874"), /always taken: it is the iPhone 18 Pro/);
});

test("the keyboard's first-use tips are switched off, and its other settings stay", () => {
  const file = path.join(folder("NEW"), "data/Library/Preferences/com.apple.keyboard.preferences.plist");
  const tips = () => JSON.parse(fs.readFileSync(file, "utf8"));
  quietTips("NEW");
  assert.equal(tips().DidShowContinuousPathIntroduction, true);
  fs.writeFileSync(file, JSON.stringify({ DidShowContinuousPathIntroduction: false, KeyboardsCurrentAndNext: ["en_US"] }));
  quietTips("NEW");
  assert.deepEqual([tips().DidShowContinuousPathIntroduction, tips().KeyboardsCurrentAndNext], [true, ["en_US"]]);
});
