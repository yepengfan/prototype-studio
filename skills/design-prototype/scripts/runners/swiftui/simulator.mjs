// The one simulator this skill owns. It is found by its name; no other
// simulator is ever used, changed, started or stopped.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { UserError } from "../../lib/workspace.mjs";
import { megabytes, must, run, withCleanup, withLock } from "./tools.mjs";

export const NAME = process.env.PROTO_SIMULATOR_NAME ?? "design-prototype (skill)";
const INSTALL = "Open Xcode > Settings > Components and install iOS, or run: xcodebuild -downloadPlatform iOS\nIt is several gigabytes, so ask the user first.";

const simctl = (/** @type {string[]} */ ...args) => must("xcrun", ["simctl", ...args]);

const folder = (/** @type {string} */ udid) => path.join(os.homedir(), "Library/Developer/CoreSimulator/Devices", udid);
/** Pictures of every built-in lock screen: iOS draws them again at each start and never deletes the old ones, about 160 MB each time. */
const LOCK_SCREENS = "data/Library/Application Support/PRBPosterExtensionDataStore";

/** @typedef {{ version: string, identifier: string, root: string, device: string }} Runtime */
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
    if (newest?.model) usable.push({ version: r.version, identifier: r.identifier, root: r.runtimeRoot, device: newest.id });
  }
  const order = (/** @type {string} */ v) => v.split(".").map(Number).reduce((sum, n, i) => sum + n / 1000 ** i, 0);
  // A simulator newer than Xcode's SDK is not a match for it.
  const fits = usable.filter((r) => order(r.version) < order(sdk) + 1 / 1000).sort((a, b) => order(b.version) - order(a.version));
  if (!fits.length) throw new UserError(`No iOS simulator is installed for this Xcode (SDK ${sdk}). ${INSTALL}`);
  return fits[0];
}

/** @returns {Promise<{ udid: string, state: string, runtime: string, dataPath: string }[]>} */
async function own() {
  const { devices } = JSON.parse(await simctl("list", "devices", "-j"));
  return Object.entries(devices).flatMap(([id, list]) => list.filter((/** @type {any} */ d) => d.name === NAME).map((/** @type {any} */ d) => ({ ...d, runtime: id })));
}

/** Reuse the simulator, or make it when it is missing or belongs to an older iOS. */
async function ensure() {
  const { identifier, device } = await runtime();
  let udid = "";
  for (const d of await own()) {
    if (!udid && d.runtime === identifier) udid = d.udid;
    else await simctl("delete", d.udid);
  }
  if (udid) return udid;
  console.error(`Creating the simulator "${NAME}" (first run only) ...`);
  return (await simctl("create", NAME, device, identifier)).trim();
}

/**
 * Run something in the started simulator. Checks from other prototypes and
 * projects wait for their turn, and it is shut down afterwards.
 * @template T
 * @param {(simulator: { udid: string, restart: () => Promise<void> }) => Promise<T>} action
 * @returns {Promise<T>}
 */
export const withSimulator = (action) =>
  withLock("simulator", "Another check is using the simulator. Waiting for it to finish ...", async () => {
    const udid = await ensure();
    const stop = () => {
      spawnSync("xcrun", ["simctl", "shutdown", udid], { stdio: "ignore" });
      fs.rmSync(path.join(folder(udid), LOCK_SCREENS), { recursive: true, force: true, maxRetries: 3 });
    };
    const start = async () => {
      // Still running means an earlier check was killed; start clean.
      stop();
      await must("xcrun", ["simctl", "bootstatus", udid, "-b"], { timeout: 300_000 });
      await run("xcrun", ["simctl", "status_bar", udid, "override", "--time", "9:41", "--batteryState", "charged", "--batteryLevel", "100", "--wifiBars", "3", "--cellularBars", "4"]);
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

export async function simulatorUse() {
  const list = await own();
  return { count: list.length, size: list.reduce((sum, d) => sum + megabytes(folder(d.udid)), 0) };
}

export const removeSimulator = () =>
  withLock("simulator", "A check is using the simulator. Waiting for it to finish ...", async () => {
    for (const { udid } of await own()) {
      await run("xcrun", ["simctl", "shutdown", udid]);
      await simctl("delete", udid);
    }
  });
