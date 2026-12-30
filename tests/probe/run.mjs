// Temporary: answers whether this works on GitHub's Macs. Builds the Mac prototype and walks it, several sets at once. Reuses the skill's own
// project writer and publisher, unchanged. Usage: node run.mjs [--build] [--walk other/Walk.swift] [--runs 1] [--sets light-small,...] [--one-at-a-time]
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { publish } from "../../skills/design-prototype/scripts/runners/swiftui/walk.mjs";
import { writeProject } from "../../skills/design-prototype/scripts/runners/swiftui/project.mjs";

const here = import.meta.dirname;
const work = "/tmp/design-prototype-mac"; // Outside the skill's shared caches.
const { values } = parseArgs({ options: { build: { type: "boolean" }, walk: { type: "string" }, runs: { type: "string", default: "1" }, sets: { type: "string", default: "light-small,dark-small,light-large,dark-large" }, "one-at-a-time": { type: "boolean" } } });
const SIZES = { small: "900x600", large: "1440x900" };
const sources = path.join(here, "../../examples/calendar/.prototypes/calendar");
const app = path.join(work, "derived/Build/Products/Debug/Prototype.app");

const run = (command, args) => new Promise((resolve) => {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => (out += d));
  child.on("close", (code) => resolve({ code, out }));
});

async function build() {
  const swift = [...fs.readdirSync(sources), ...fs.readdirSync(path.join(sources, "Pages")).map((f) => `Pages/${f}`)].filter((f) => f.endsWith(".swift")).map((f) => (values.walk && f === "Walk.swift" ? path.resolve(values.walk) : path.join(sources, f)));
  const setup = path.join(here, "../../examples/calendar/.prototypes/systems/apple/Setup.swift");
  const runtime = ["PrototypeMacApp.swift", "MacWalk.swift", "MenuDrawing.swift"].map((f) => path.join(here, "../../skills/design-prototype/template/swiftui/mac", f));
  const project = writeProject(path.join(work, "xcode"), { app: [...runtime, setup, ...swift], target: "26.0", language: "en" });
  const started = Date.now();
  const { code, out } = await run("xcodebuild", ["build", "-quiet", "-project", project, "-scheme", "Prototype", "-sdk", "macosx", "-derivedDataPath", path.join(work, "derived"),
    "SDKROOT=macosx", "SUPPORTED_PLATFORMS=macosx", "MACOSX_DEPLOYMENT_TARGET=26.0", "ARCHS=arm64", "CODE_SIGNING_ALLOWED=NO", "CODE_SIGN_IDENTITY=", "COMPILER_INDEX_STORE_ENABLE=NO", "INFOPLIST_KEY_LSUIElement=YES", "PRODUCT_BUNDLE_IDENTIFIER=local.design-prototype.mac"]);
  console.log(`build: exit ${code}, ${((Date.now() - started) / 1000).toFixed(1)} s, ${spawnSync("du", ["-sh", work], { encoding: "utf8" }).stdout.split("\t")[0]}`);
  if (code) { console.log(out.split("\n").filter((l) => /error/.test(l)).slice(0, 20).join("\n") || out.slice(-1500)); process.exit(1); }
}

/** At most this many copies of the app at once. */
const slots = Array.from({ length: values["one-at-a-time"] ? 1 : 6 }, () => Promise.resolve());
let turn = 0;
const queued = (job) => {
  const at = turn++ % slots.length;
  const result = slots[at].then(() => job(at));
  slots[at] = result.catch(() => {});
  return result;
};

/** Starts that macOS refused, and that were tried again. */
const refused = [];

/** One start of the app, for one part of the walk. */
async function start(set, folder, part, state, slot = 0) {
  const [appearance, size] = set.split("-");
  // SwiftUI remembers window sizes and the last Settings tab. Cleared before each start, so runs do not leak into each other.
  const id = `local.design-prototype.mac.slot${slot}`;
  spawnSync("defaults", ["delete", id], { stdio: "ignore" });
  const own = path.join(work, `apps/${slot}/Prototype.app`);
  // "open" makes the app answer for its own permissions instead of borrowing the terminal's. -g keeps it in the background.
  const open = () => run("open", ["-g", "-n", "-W", "--stderr", path.join(folder, `stderr-${part}.txt`), own, "--args", "-walk-folder", folder, "-walk-part", String(part), "-walk-size", SIZES[size], "-walk-dark", appearance === "dark" ? "1" : "0", "-prototype-state", state,
    "-ApplePersistenceIgnoreState", "YES", "-AppleLocale", "en_US", "-AppleLanguages", "(en)", "-AppleReduceDesktopTinting", "YES", "-NSAutomaticWindowAnimationsEnabled", "NO", "-NSTextInsertionPointBlinkPeriodOff", "0", "-NSTextInsertionPointBlinkPeriodOn", "100000"]);
  let { code, out } = await open();
  // macOS sometimes refuses to start a copy right after another one ended (error -600). Then the app never ran,
  // so trying again hides nothing about the prototype. Anything that goes wrong after the start is not repeated.
  if (code && /_LSOpenURLs/.test(out)) {
    refused.push(out.trim());
    // The refused copy stays behind, suspended before its first instruction. A slot runs one copy at a time, so this is the only one.
    spawnSync("pkill", ["-9", "-f", path.join(own, "Contents/MacOS/Prototype")]);
    await new Promise((r) => setTimeout(r, 500));
    ({ out } = await open());
  }
  const file = path.join(folder, `part-${part}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { screens: [], log: [], scales: [], unsettled: 0, brightness: 0, error: { message: `part ${part} left no recording ${out}` } };
}

async function walkSet(set, folder, plan) {
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  const parts = await Promise.all(plan.map((state, part) => queued((slot) => start(set, folder, part, state, slot))));
  await queued((slot) => start(set, folder, 998, "", slot));
  return {
    size: parts[0].size, brightness: parts[0].brightness, permissions: parts[0].permissions, screens: parts.flatMap((p) => p.screens),
    unsettled: parts.reduce((sum, p) => sum + p.unsettled, 0), scales: [...new Set(parts.flatMap((p) => p.scales))], log: parts.flatMap((p) => p.log), errors: parts.flatMap((p) => p.error ?? []),
  };
}

async function watch(output) {
  const tool = path.join(work, "watch");
  if (!fs.existsSync(tool)) spawnSync("swiftc", ["-O", path.join(here, "watch.swift"), "-o", tool], { stdio: "inherit" });
  const child = spawn(tool, ["Prototype", output], { stdio: ["pipe", "inherit", "inherit"] });
  await new Promise((r) => setTimeout(r, 300));
  return () => new Promise((resolve) => { child.on("close", () => resolve(JSON.parse(fs.readFileSync(output, "utf8")))); child.stdin.end(); });
}

fs.mkdirSync(work, { recursive: true });
if (values.build) await build();
// One copy per slot with its own identifier, because the copies must not share their defaults. Cheap: APFS clones.
slots.forEach((_, slot) => {
  const own = path.join(work, `apps/${slot}`);
  fs.rmSync(own, { recursive: true, force: true });
  fs.mkdirSync(own, { recursive: true });
  spawnSync("cp", ["-cR", app, own]);
  spawnSync("plutil", ["-replace", "CFBundleIdentifier", "-string", `local.design-prototype.mac.slot${slot}`, path.join(own, "Prototype.app/Contents/Info.plist")]);
});
const sets = values.sets.split(",");
const results = [];
for (let i = 1; i <= Number(values.runs); i++) {
  const stop = await watch(path.join(work, "watch.json"));
  const started = Date.now();
  const first = path.join(work, "walk", "plan");
  fs.mkdirSync(first, { recursive: true });
  const { plan } = await start("light-small", first, 999, "");
  const one = async (set) => [set, await walkSet(set, path.join(work, "walk", set), plan)];
  const recordings = await Promise.all(sets.map(one));
  const seconds = (Date.now() - started) / 1000;
  const desk = await stop();
  const errors = recordings.flatMap(([set, r]) => r.errors.map((e) => `[${set}] ${path.basename(e.file ?? "")}:${e.line} ${e.message}`));
  const different = recordings.map(([set]) => new Set(fs.readdirSync(path.join(work, "walk", set)).filter((f) => /^\d.*png$/.test(f)).map((f) => createHash("sha1").update(fs.readFileSync(path.join(work, "walk", set, f))).digest("hex"))).size);
  results.push({ run: i, seconds, different, screens: recordings.map(([, r]) => r.screens.length), unsettled: recordings.map(([, r]) => r.unsettled), errors, refused: refused.splice(0), scales: recordings[0][1].scales, permissions: recordings[0][1].permissions, front: desk.samplesPrototypeInFront, pointerMoved: desk.samplesPointerMoved, windows: [...new Set(desk.events.filter((e) => e.kind === "window on screen").map((e) => /layer (\S+)/.exec(e.text)[1]))], frontChanges: desk.events.filter((e) => e.kind === "front").length - 1 });
  console.log(JSON.stringify(results.at(-1)));
  if (!values.walk && !errors.length && i === Number(values.runs)) {
    const out = path.join(work, "published");
    fs.rmSync(out, { recursive: true, force: true });
    const saved = Object.fromEntries(recordings.map(([set, r]) => [set, publish(r, path.join(work, "walk", set), path.join(out, set))]));
    fs.writeFileSync(path.join(out, "walk.json"), JSON.stringify({ sets: saved }, null, 2));
    const log = new Set(recordings.flatMap(([, r]) => r.log));
    if (log.size) console.log([...log].join("\n"));
  }
}
if (results.some((r) => r.errors.length)) process.exitCode = 1;
fs.writeFileSync(path.join(work, "results.json"), JSON.stringify(results, null, 1));
