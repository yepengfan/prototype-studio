// The simulators this skill made: one, and one more for each further iPhone size. They are
// found by their name, but a name proves nothing: a user can give any simulator to the skill
// with PROTO_SIMULATOR_NAME. So each gets a mark when it is made, and without that mark none
// is ever used, changed, started, stopped or deleted.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { UserError, writeJson } from "../../lib/workspace.mjs";
import { megabytes, must, run, spawnText, withCleanup, withLock } from "./tools.mjs";

export const NAME = process.env.PROTO_SIMULATOR_NAME?.trim() || "design-prototype (skill)";
const INSTALL = "Open Xcode > Settings > Components and install iOS, or run: xcodebuild -downloadPlatform iOS\nIt is several gigabytes, so ask the user first.";

const simctl = (/** @type {string[]} */ ...args) => must("xcrun", ["simctl", ...args]);

const folder = (/** @type {string} */ udid) => path.join(os.homedir(), "Library/Developer/CoreSimulator/Devices", udid);
/** Lies in the simulator's own folder, so it disappears with it. */
const MARK = "design-prototype.json";
/** Pictures of every built-in lock screen: iOS draws them again at each start and never deletes the old ones, about 160 MB each time. */
const LOCK_SCREENS = "data/Library/Application Support/PRBPosterExtensionDataStore";

/** The keyboard explains itself the first time it opens, over its whole area. These are iOS's own notes that it did. */
const TIPS = "data/Library/Preferences/com.apple.keyboard.preferences.plist";
const TIPS_SEEN = ["DidShowContinuousPathIntroduction", "DidShowGestureKeyboardIntroduction", "DidShowInlineCompletionEducationTip", "DidShowGenmojiSuggestionsOnboarding", "KeyboardDidShowGenmojiTip", "KeyboardDidShowProductivityTutorial", "UIKeyboardDidShowInternationalInfoIntroduction"];

/**
 * @typedef {{ version: string, identifier: string, root: string, device: string, phones: Phone[] }} Runtime  `device`: the default model.
 * @typedef {{ id: string, name: string, bundle: string }} Phone  Apple lists the newest first.
 * @typedef {{ udid: string, name: string, runtime: string }} Device
 */
/** @type {Promise<Runtime> | undefined} */
let found;

/** The iOS version prototypes run on: the SDK's own if its simulator is installed, else the newest. */
export const runtime = () => (found ??= findRuntime());

async function findRuntime() {
  const sdk = (await must("xcrun", ["--sdk", "iphonesimulator", "--show-sdk-version"])).trim();
  const { runtimes } = JSON.parse(await simctl("list", "runtimes", "-j"));
  /** @type {Runtime[]} */
  const usable = [];
  for (const r of runtimes) {
    if (!r.isAvailable || r.platform !== "iOS") continue;
    const phones = r.supportedDeviceTypes.filter((/** @type {any} */ d) => d.productFamily === "iPhone");
    // A plain Pro model: common, and its size is what most designs are drawn for.
    const newest = phones
      .map((/** @type {any} */ d) => ({ id: d.identifier, model: Number(/^iPhone (\d+) Pro$/.exec(d.name)?.[1] ?? 0) }))
      .sort((/** @type {any} */ a, /** @type {any} */ b) => b.model - a.model)[0];
    if (newest?.model) usable.push({ version: r.version, identifier: r.identifier, root: r.runtimeRoot, device: newest.id, phones: phones.map((/** @type {any} */ d) => ({ id: d.identifier, name: d.name, bundle: d.bundlePath })) });
  }
  const order = (/** @type {string} */ v) => v.split(".").map(Number).reduce((sum, n, i) => sum + n / 1000 ** i, 0);
  // A simulator newer than Xcode's SDK is not a match for it.
  const fits = usable.filter((r) => order(r.version) < order(sdk) + 1 / 1000).sort((a, b) => order(b.version) - order(a.version));
  if (!fits.length) throw new UserError(`No iOS simulator is installed for this Xcode (SDK ${sdk}). ${INSTALL}`);
  return fits[0];
}

/** The screen of a model in points, such as "375x667", as Apple's description of it says. */
function screenOf(/** @type {string} */ bundle) {
  const read = spawnSync("plutil", ["-extract", "capabilities.ScreenDimensionsCapability", "json", "-o", "-", path.join(bundle, "Contents/Resources/capabilities.plist")], { encoding: "utf8" });
  if (read.status !== 0) return "";
  const screen = JSON.parse(read.stdout);
  return `${Math.round(screen["main-screen-width"] / screen["main-screen-scale"])}x${Math.round(screen["main-screen-height"] / screen["main-screen-scale"])}`;
}

/**
 * The newest model with this screen. A size nobody makes, or the one that is taken anyway, is a mistake in prototype.json.
 * @returns {{ id: string, problem?: undefined } | { id?: undefined, problem: string }}
 */
export function phoneFor(/** @type {Runtime} */ { version, device, ...rest }, /** @type {string} */ size) {
  const phones = rest.phones.map((phone) => ({ ...phone, size: screenOf(phone.bundle) }));
  const usual = phones.find((phone) => phone.id === device);
  if (size === usual?.size) return { problem: `"sizes" in prototype.json lists ${size}, which is always taken: it is the ${usual.name}. List only further sizes.` };
  const found = phones.find((phone) => phone.size === size);
  if (found) return { id: found.id };
  /** @type {Map<string, string>} */
  const others = new Map();
  for (const phone of phones) if (phone.size && phone.size !== usual?.size && !others.has(phone.size)) others.set(phone.size, phone.name);
  const list = [...others].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })).map(([at, name]) => `${at} (${name})`).join(", ");
  return { problem: `"sizes" in prototype.json lists ${size}, but no iPhone with iOS ${version} has that many points. There are: ${list}.` };
}

/** Its name in Xcode's list. The size is part of it, because each size needs a simulator of its own. */
const nameOf = (/** @type {string | undefined} */ size) => (size ? `${NAME} ${size}` : NAME);

/** Everything that has one of our names, whoever made it. */
async function named() {
  const { devices } = JSON.parse(await simctl("list", "devices", "-j"));
  /** @type {Device[]} */
  const all = Object.entries(devices).flatMap(([runtime, list]) => list.map((/** @type {any} */ d) => ({ udid: d.udid, name: d.name, runtime })));
  return all.filter((d) => d.name === NAME || (d.name.startsWith(`${NAME} `) && /^\d+x\d+$/.test(d.name.slice(NAME.length + 1))));
}

/** Written by this skill right after making it, for exactly this one: a copy of a simulator has another id. */
function isOurs(/** @type {string} */ udid) {
  try {
    return JSON.parse(fs.readFileSync(path.join(folder(udid), MARK), "utf8")).udid === udid;
  } catch {
    return false;
  }
}
const mark = (/** @type {string} */ udid) => writeJson(path.join(folder(udid), MARK), { udid, madeBy: "design-prototype" });

/** The only way a simulator is deleted here. */
async function remove(/** @type {string} */ udid) {
  if (!isOurs(udid)) throw new UserError(`The simulator ${udid} was not made by this skill, so it is not deleted.`);
  await simctl("delete", udid);
}

/** Apps somebody installed in a simulator, read from its files without starting it. */
function appsIn(/** @type {string} */ udid) {
  const root = path.join(folder(udid), "data/Containers/Bundle/Application");
  const inside = (/** @type {string} */ dir) => (fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() ? fs.readdirSync(dir).map((name) => path.join(dir, name)) : []);
  return inside(root).flatMap(inside).filter((app) => app.endsWith(".app")).map((app) => spawnText("plutil", ["-extract", "CFBundleIdentifier", "raw", "-o", "-", path.join(app, "Info.plist")]) || path.basename(app));
}
const othersIn = (/** @type {string} */ udid) => appsIn(udid).filter((id) => !/^local\.design-prototype\./.test(id));

const iosOf = (/** @type {Device} */ d) => `iOS ${/iOS-(\d+(?:-\d+)*)/.exec(d.runtime)?.[1].replaceAll("-", ".") ?? "unknown"}`;
const describe = (/** @type {Device} */ d) => `"${d.name}" (${iosOf(d)}, ${d.udid})`;

/** What to do about simulators without our mark. Nothing was changed when this is said. */
function notOurs(/** @type {Device[]} */ list) {
  const lines = list.map((d) => {
    const others = othersIn(d.udid);
    return `  ${describe(d)}\n    ${others.length ? `It holds other apps, so it is used for something else: ${others.join(", ")}` : `No app is in it, or only the skill's own. If it is not needed for anything else: storage --adopt ${d.udid}`}`;
  });
  return new UserError(`There is a simulator with the name this skill uses, but nothing shows that the skill made it. It was left alone:
${lines.join("\n")}
Ask the user. Version 0.3.3 and older made one called "design-prototype (skill)" without leaving a mark. "storage --adopt" hands a simulator to the skill, which from then on changes it and deletes it when iOS is updated or with "storage --clean".
To keep it as it is, set PROTO_SIMULATOR_NAME to a name no simulator has, or rename it in Xcode > Window > Devices and Simulators. The skill then makes its own.`);
}

/** The user says that a simulator from before the marks is ours. One with other apps in it stays theirs. */
export async function adopt(/** @type {string} */ udid) {
  const list = await named();
  const device = list.find((d) => d.udid === udid);
  if (!device) throw new UserError(`No simulator called "${NAME}" has the id ${udid}.${list.length ? ` There is: ${list.map(describe).join(", ")}.` : ""}`);
  const others = othersIn(udid);
  if (others.length) throw new UserError(`${describe(device)} holds apps that are not the skill's: ${others.join(", ")}. It was left alone. Set PROTO_SIMULATOR_NAME to a name no simulator has, and the skill makes its own.`);
  mark(udid);
  return describe(device);
}

/** Our simulator for a size. Made when it is missing, and made again for a newer iOS. Exported for the tests. */
export async function ensure(/** @type {string} */ size = "") {
  const wanted = await runtime();
  const { identifier } = wanted;
  const { id: model, problem } = size ? phoneFor(wanted, size) : { id: wanted.device };
  if (!model) throw new UserError(problem ?? "");
  const name = nameOf(size);
  const same = (await named()).filter((d) => d.name === name);
  const ours = same.filter((d) => isOurs(d.udid));
  const keep = ours.find((d) => d.runtime === identifier);
  if (!keep && ours.length < same.length) throw notOurs(same.filter((d) => !ours.includes(d)));
  for (const old of ours) if (old !== keep) await remove(old.udid);
  if (keep) return keep.udid;
  console.error(`Creating the simulator "${name}" (first run only) ...`);
  const udid = (await simctl("create", name, model, identifier)).trim();
  mark(udid);
  return udid;
}

/** While it is shut down, when nothing in it holds its settings in memory. Exported for the tests. */
export function quietTips(/** @type {string} */ udid) {
  const file = path.join(folder(udid), TIPS);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) spawnSync("plutil", ["-create", "binary1", file]);
  for (const tip of TIPS_SEEN) spawnSync("plutil", ["-replace", tip, "-bool", "YES", file]);
}

/**
 * Run something in the started simulator. Checks from other prototypes and
 * projects wait for their turn, and it is shut down afterwards.
 * @template T
 * @param {string | undefined} size  A further iPhone size, or none for the usual one.
 * @param {(simulator: { udid: string, restart: () => Promise<void> }) => Promise<T>} action
 * @returns {Promise<T>}
 */
export const withSimulator = (size, action) =>
  withLock("simulator", "Another check is using the simulator. Waiting for it to finish ...", async () => {
    const udid = await ensure(size);
    const stop = () => {
      spawnSync("xcrun", ["simctl", "shutdown", udid], { stdio: "ignore" });
      fs.rmSync(path.join(folder(udid), LOCK_SCREENS), { recursive: true, force: true, maxRetries: 3 });
    };
    const start = async () => {
      // Still running means an earlier check was killed; start clean.
      stop();
      quietTips(udid);
      await must("xcrun", ["simctl", "bootstatus", udid, "-b"], { timeout: 300_000 });
      // One that starts in light mode ignores the first change to dark that the walk asks for.
      await run("xcrun", ["simctl", "ui", udid, "appearance", "dark"]);
      await run("xcrun", ["simctl", "status_bar", udid, "override", "--time", "9:41", "--batteryState", "charged", "--batteryLevel", "100", "--wifiBars", "3", "--cellularBars", "4", "--operatorName", ""]);
    };
    return withCleanup(stop, async () => {
      try {
        await start();
        return await action({ udid, restart: start });
      } finally {
        stop();
      }
    });
  });

/** Ours, and what only shares the name. */
async function sorted() {
  const all = await named();
  const ours = all.filter((d) => isOurs(d.udid));
  return { ours, others: all.filter((d) => !ours.includes(d)) };
}

export async function simulatorUse() {
  const { ours, others } = await sorted();
  return { count: ours.length, size: ours.reduce((sum, d) => sum + megabytes(folder(d.udid)), 0), others: others.map(describe) };
}

/** Deletes ours and nothing else. */
export async function deleteOurs() {
  for (const { udid } of (await sorted()).ours) {
    await run("xcrun", ["simctl", "shutdown", udid]);
    await remove(udid);
  }
}

const alone = (/** @type {() => Promise<any>} */ action) => withLock("simulator", "A check is using the simulator. Waiting for it to finish ...", action);
export const removeSimulator = () => alone(deleteOurs);
export const adoptSimulator = (/** @type {string} */ udid) => alone(() => adopt(udid));
