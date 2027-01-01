// "Open the app" for iPhone prototypes, up to the edge of Apple's tools. Those are replaced by
// small stand-ins and the home folder by an empty one, so no simulator and no window is touched.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { writeJson } from "../skills/design-prototype/scripts/lib/workspace.mjs";
import { makeWorkspace } from "./helpers.mjs";

const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "proto-open-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const [state, bin, home, xcode] = ["state.json", "bin", "home", "Xcode.app/Contents"].map((name) => path.join(root, name));
const devices = path.join(home, "Library/Developer/CoreSimulator/Devices");
const IOS = "com.apple.CoreSimulator.SimRuntime.iOS-27-3";
const begin = `#!${process.execPath}\nconst fs = require("node:fs"), path = require("node:path"); const args = process.argv.slice(2); const file = ${JSON.stringify(state)}; const before = fs.readFileSync(file, "utf8"), s = JSON.parse(before); const done = (text = "", code = 0) => { const now = JSON.stringify(s); if (now !== before) fs.writeFileSync(file, now); process.stdout.write(text + "\\n"); process.exit(code); };`;
/** One simulator at most, and one app in it. Every call that changes something is written down. The others
 * write nothing, because the process that watches the simulator makes some at any time. */
const tools = {
  "xcode-select": `done(${JSON.stringify(path.join(xcode, "Developer"))});`,
  xcodebuild: 'done("Xcode 27.3");',
  ps: "done(s.ps);",
  open: 's.calls.push(["open", ...args].join(" ")); done("", s.fail === "open" ? 1 : 0);',
  kill: 's.calls.push(["kill", ...args].join(" ")); done();',
  osascript: 'done(JSON.stringify({ front: 0, idle: 0, windows: 1 }));',
  cp: "fs.cpSync(args[1], args[2], { recursive: true }); done();",
  plutil: `
    const at = args.at(-1), read = () => JSON.parse(fs.readFileSync(at, "utf8"));
    if (args[0] === "-extract") { const value = fs.existsSync(at) ? read()[args[1]] : undefined; done(value ?? "", value ? 0 : 1); }
    if (args[0] === "-replace" && fs.existsSync(at)) fs.writeFileSync(at, JSON.stringify({ ...read(), [args[1]]: args[3] }));
    done();`,
  xcrun: `
    if (args[0] === "--sdk") done("27.3");
    const set = args[1] === "--set" ? args.splice(1, 2)[1] : "";
    const [, command, ...rest] = args, dir = set || ${JSON.stringify(devices)};
    if (set && !fs.existsSync(set)) done("Provided set path does not exist: " + set, 1);
    if (command === "list" && rest[0] === "runtimes") done(JSON.stringify({ runtimes: [{ identifier: "${IOS}", version: "27.3", isAvailable: true, platform: "iOS", runtimeRoot: "/", supportedDeviceTypes: [{ name: "iPhone 18 Pro", identifier: "type.18", productFamily: "iPhone", bundlePath: "/" }] }] }));
    if (command === "list") done(JSON.stringify({ devices: { "${IOS}": s.devices.filter((d) => d.set === set) } }));
    s.calls.push([...(set ? ["(own set)"] : []), command, ...rest].join(" "));
    const device = s.devices.find((d) => rest.includes(d.udid));
    if (command === "create") { s.devices.push({ udid: "MADE", name: rest[0], state: "Shutdown", set }); fs.mkdirSync(path.join(dir, "MADE"), { recursive: true }); done("MADE"); }
    if (command === "bootstatus") { if (s.fail === "boot") done("it hangs", 1); device.state = "Booted"; }
    if (command === "shutdown") device.state = "Shutdown";
    const app = path.join(dir, rest[0], "data/Containers/Bundle/Application/ONE/Prototype.app");
    if (command === "uninstall") fs.rmSync(app, { recursive: true });
    if (command === "install") { if (s.fail === "install") done("no room", 1); fs.cpSync(rest[1], app, { recursive: true }); }
    if (command === "launch") done(rest[1] + ": " + (s.fail === "launch" ? 99999999 : ${process.pid}));
    done();`,
};
fs.mkdirSync(bin);
for (const [name, code] of Object.entries(tools)) fs.writeFileSync(path.join(bin, name), `${begin}${code}\n`, { mode: 0o755 });
// Xcode 27's app for simulators.
const hub = path.join(xcode, "Applications/DeviceHub.app");
fs.mkdirSync(hub, { recursive: true });

Object.assign(process.env, { PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: home, PROTO_SWIFTUI_HOME: path.join(home, "cache"), PROTO_SIMULATOR_NAME: "Notes phone" });
const { launch } = await import("../skills/design-prototype/scripts/runners/swiftui/open-iphone.mjs");
const { keepForOpening, openIphone } = await import("../skills/design-prototype/scripts/runners/swiftui/open.mjs");
const { shutDown, simulatorUse, deleteOurs } = await import("../skills/design-prototype/scripts/runners/swiftui/simulator.mjs");
const { tryLock } = await import("../skills/design-prototype/scripts/runners/swiftui/tools.mjs");
const { fresh, judge } = await import("../skills/design-prototype/scripts/runners/swiftui/open-watch.mjs");
const { viewersIn } = await import("../skills/design-prototype/scripts/runners/swiftui/viewer.mjs");
/** The app of the pictures. */
const kept = path.join(root, "kept/Prototype.app");
fs.mkdirSync(kept, { recursive: true });
fs.writeFileSync(path.join(kept, "Info.plist"), JSON.stringify({ CFBundleIdentifier: "local.design-prototype.app" }));
/** lockf belongs to macOS. */
const mac = { skip: process.platform !== "darwin" && "needs macOS" };

const read = () => JSON.parse(fs.readFileSync(state, "utf8"));
const set = (/** @type {object} */ values) => fs.writeFileSync(state, JSON.stringify({ ...read(), ...values }));
/** What happened since the last time. */
const calls = () => {
  const list = read().calls;
  set({ calls: [] });
  return list.map((/** @type {string} */ call) => call.replaceAll(root, ""));
};
beforeEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.mkdirSync(home);
  fs.writeFileSync(state, JSON.stringify({ calls: [], devices: [], ps: "" }));
});

/** @param {string} stamp */
async function opening(stamp) {
  /** @type {string[]} */
  const steps = [];
  const problem = await launch({ kept, copy: path.join(root, "copy/Prototype.app"), stamp, name: "Notes", arguments: ["-AppleLocale", "en_US"] }, (step) => void steps.push(step));
  assert.equal(fs.existsSync(path.join(root, "copy")), false);
  return { problem, steps };
}
const START = "launch MADE local.design-prototype.open -AppleLocale en_US";
// A copy of its own, which stops nobody's simulator when it is quit.
const SHOW = "open -n -a /Xcode.app/Contents/Applications/DeviceHub.app devices://device/open?id=MADE --args -shutdownStartedDevicesOnQuit NO -CurrentDeviceUDID MADE";

test("the first opening makes a simulator, later ones only bring the same app to the front", mac, async () => {
  const first = await opening("notes 1");
  assert.deepEqual(first, { problem: null, steps: ["create", "launch"] });
  assert.deepEqual(calls(), ["create Notes phone open type.18 " + IOS, "bootstatus MADE -b", "install MADE /copy/Prototype.app", START, SHOW]);
  const info = JSON.parse(fs.readFileSync(path.join(devices, "MADE/data/Containers/Bundle/Application/ONE/Prototype.app/Info.plist"), "utf8"));
  assert.deepEqual(info, { CFBundleIdentifier: "local.design-prototype.open", CFBundleName: "Notes", CFBundleDisplayName: "Notes", PrototypeStamp: "notes 1" });

  assert.deepEqual((await opening("notes 1")).steps, ["launch"]);
  assert.deepEqual(calls(), [START, SHOW]);
  // Another version or another prototype takes its place, with nothing left of the first. Of the
  // apps with simulator windows only ours is replaced, never the one the user has open.
  const hubs = `${hub}/Contents/MacOS/DeviceHub`;
  set({ ps: `  71 ${hubs}\n  72 ${hubs} -shutdownStartedDevicesOnQuit NO -CurrentDeviceUDID MADE\n` });
  await opening("garden 7");
  set({ ps: "" });
  assert.deepEqual(calls(), ["uninstall MADE local.design-prototype.open", "install MADE /copy/Prototype.app", START, "kill -KILL 72", SHOW]);
  // Shut down in between.
  await shutDown("MADE", "");
  assert.deepEqual((await opening("garden 7")).steps, ["start", "launch"]);
  assert.deepEqual(calls(), ["shutdown MADE", "bootstatus MADE -b", START, SHOW]);
});

test("a prototype opened twice stays as it was left, with and without a language of its own", mac, async (t) => {
  const ws = makeWorkspace(t), products = path.dirname(kept);
  for (const locale of [undefined, "zh_CN"]) {
    const info = /** @type {any} */ ({ id: "demo", name: "Notes", platform: "swiftui", locale });
    writeJson(path.join(ws.dir, "demo/screens/walk.json"), { source: "abc" });
    keepForOpening(ws, info, /** @type {any} */ ({ products }), "abc");
    for (const installs of [1, 0]) {
      assert.deepEqual(await openIphone(ws, info), { built: false });
      assert.equal(calls().filter((/** @type {string} */ call) => call.startsWith("install ")).length, installs, `${locale}`);
    }
  }
});

test("whatever goes wrong is said, and the next try begins clean", mac, async () => {
  set({ fail: "boot" });
  await assert.rejects(opening("notes 1"), /The simulator did not start:\nit hangs/);
  assert.equal(calls().at(-1), "shutdown MADE");
  for (const [fail, message] of /** @type {const} */ ([["install", /did not accept the app: no room/], ["launch", /did not start: it ended at once/], ["open", /window did not open/]])) {
    set({ fail });
    const { problem } = await opening(`notes ${fail}`);
    assert.equal(problem?.code, "failed");
    assert.match(problem?.message ?? "", message);
  }
});

test("storage leaves the simulator alone while a prototype is open in it", mac, async () => {
  await opening("notes 1");
  calls();
  assert.deepEqual(await deleteOurs(), ['"Notes phone open"']);
  assert.deepEqual((await simulatorUse()).opening.count, 1);
  assert.deepEqual(calls(), []);
  // Nor is it shut down during an opening, or when somebody has opened something since.
  const release = await tryLock("open-simulator");
  assert.equal(await shutDown("MADE", ""), false);
  release?.();
  assert.equal(await shutDown("MADE", "", () => true), false);
  assert.deepEqual(calls(), []);
  // The lock is free a moment after it was released. Whoever watches the simulator tries again, too.
  while (!(await shutDown("MADE", ""))) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(await deleteOurs(), []);
});

test("the simulator is shut down when its window is gone, or an hour after the last use, and not before", () => {
  const minute = 60_000;
  const see = (/** @type {{ used: number, gone: number }} */ memory, /** @type {number} */ at, /** @type {number[]} */ pids, front = 0, idle = 0, windows = 1) => judge(memory, { at: at * minute, pids, attention: { front, idle: idle * 60, windows } });
  /** @type {{ used: number, gone: number, close?: boolean }} */
  let memory = see({ used: 0, gone: 0 }, 1, []);
  memory = see(memory, 2, []);
  assert.equal(memory.close, false);
  assert.equal(see(memory, 3, []).close, true);
  assert.deepEqual(see(memory, 3, [7]), { used: 0, gone: 0, close: false });
  // A start can take minutes, and its window appears last.
  memory = fresh(0);
  for (let look = 1; look <= 10; look++) memory = see(memory, look / 4, look < 5 ? [] : [7], 0, 0, 0);
  assert.equal(memory.close, false);
  assert.equal(see(memory, 3, [7], 0, 0, 0).close, true);
  // It was there: from then on it counts again.
  memory = see(memory, 3, [7]);
  for (let look = 1; look <= 2; look++) memory = see(memory, 3, [7], 0, 0, 0);
  assert.equal(memory.close, false);
  // The window is closed, its app still runs.
  assert.equal(see(memory, 3, [7], 7, 0, 0).close, true);
  // In use all day.
  memory = { used: 0, gone: 0 };
  for (let at = 1; at < 600; at++) {
    memory = see(memory, at, [7], 7);
    assert.equal(memory.close, false);
  }
  // Another app in front for an hour, or nobody at the Mac.
  assert.deepEqual([see(memory, 650, [7], 8).close, see(memory, 660, [7], 8).close], [false, true]);
  assert.deepEqual([see(memory, 650, [7], 7, 51).close, see(memory, 661, [7], 7, 62).close], [false, true]);
  // Nobody can tell what is in front: then only the time counts.
  assert.equal(judge(memory, { at: 700 * minute, pids: [7], attention: null }).close, true);
});

test("only the app that shows our simulator counts, never another copy", () => {
  const simulator = "/Applications/Xcode.app/Contents/Developer/Applications/Simulator.app/Contents/MacOS/Simulator";
  const hub = "/Applications/Xcode.app/Contents/Applications/DeviceHub.app/Contents/MacOS/DeviceHub";
  const list = [
    `  10 ${simulator}`,
    `  11 ${simulator} -DeviceSetPath /Users/a b/cache/open-simulators -CurrentDeviceUDID OURS`,
    `  12 ${simulator} -CurrentDeviceUDID THEIRS`,
    "  13 grep -CurrentDeviceUDID OURS",
    `  14 ${hub}`,
    `  15 ${hub} -shutdownStartedDevicesOnQuit NO -CurrentDeviceUDID OURS`,
  ].join("\n");
  assert.deepEqual(viewersIn(list, "OURS"), [11, 15]);
});

test("with Xcode 26 the simulator is in a folder of its own, and a second Simulator app knows only that", mac, () => {
  const code = `const { launch } = await import(${JSON.stringify(new URL("../skills/design-prototype/scripts/runners/swiftui/open-iphone.mjs", import.meta.url).href)});
    const problem = await launch({ kept: ${JSON.stringify(kept)}, copy: ${JSON.stringify(path.join(root, "copy/Prototype.app"))}, stamp: "notes 1", name: "Notes", arguments: [] }, () => {});
    if (problem) throw new Error(problem.message);`;
  // Which Xcode it is, is looked up once in a process.
  fs.renameSync(hub, `${hub}-away`);
  const { status, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8" });
  fs.renameSync(`${hub}-away`, hub);
  assert.equal(status, 0, stderr);
  assert.deepEqual(calls(), [
    `(own set) create Notes phone open type.18 ${IOS}`,
    "(own set) bootstatus MADE -b",
    "(own set) install MADE /copy/Prototype.app",
    "(own set) launch MADE local.design-prototype.open",
    `open -n -a /Xcode.app/Contents/Developer/Applications/Simulator.app --args -DeviceSetPath /home/cache/open-simulators -CurrentDeviceUDID MADE`,
  ]);
});
