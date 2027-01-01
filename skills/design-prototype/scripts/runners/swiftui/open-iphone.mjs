// Opens an iPhone prototype in a simulator that is only for that, and brings its window to the
// front. A process of its own stays behind to shut the simulator down when nobody uses it.
import fs from "node:fs";
import path from "node:path";
import { cloneApp, setInfo } from "./mac-walk.mjs";
import { watch } from "./open-watch.mjs";
import { withOpenSimulator } from "./simulator.mjs";
import { spawnText } from "./tools.mjs";
import { show } from "./viewer.mjs";

/** One for all prototypes, so the last one opened is the only one in there. */
const BUNDLE = "local.design-prototype.open";
/** In the installed app: which version of which prototype it is. */
const STAMP = "PrototypeStamp";

/**
 * @param {{ kept: string, copy: string, stamp: string, name: string, arguments: string[] }} app
 * @param {(step: import("../index.mjs").OpenStep) => void} say
 * @returns {Promise<{ code: string, message: string } | null>}  What went wrong, with its code for the review page.
 */
export async function launch({ kept, copy, stamp, name, arguments: args }, say) {
  const result = await withOpenSimulator({ say, starting: watch }, async ({ udid, simctl, set }) => {
    say("launch");
    const failed = (/** @type {string} */ what, /** @type {{ code: number | null, out: string }} */ { code, out }) => ({ problem: { code: "failed", message: `${what}: ${out.trim().slice(-500) || (code === null ? "it took too long. This Mac may be busy; try again" : `code ${code}`)}` } });
    const installed = await simctl("get_app_container", udid, BUNDLE, "app");
    const same = installed.code === 0 && spawnText("plutil", ["-extract", STAMP, "raw", "-o", "-", path.join(installed.out.trim(), "Info.plist")]) === stamp;
    if (!same) {
      // With everything the other one had saved.
      if (installed.code === 0) await simctl("uninstall", udid, BUNDLE);
      try {
        fs.mkdirSync(path.dirname(copy), { recursive: true });
        cloneApp(kept, copy);
        setInfo(copy, { CFBundleIdentifier: BUNDLE, CFBundleName: name, CFBundleDisplayName: name, [STAMP]: stamp });
        const install = await simctl("install", udid, copy);
        if (install.code !== 0) return failed("The simulator did not accept the app", install);
      } finally {
        fs.rmSync(path.dirname(copy), { recursive: true, force: true });
      }
    }
    // One that still runs comes to the front as it was left.
    const started = await simctl("launch", udid, BUNDLE, ...args);
    const pid = Number(/: (\d+)\s*$/.exec(started.out)?.[1]);
    if (started.code !== 0 || !pid) return failed("The app did not start", started);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    if (!alive(pid)) return failed("The app did not start", { code: 0, out: "it ended at once" });

    const shown = await show(udid, set);
    if (shown.code !== 0) return failed("The simulator's window did not open", shown);
    watch(udid, set);
    return { problem: null };
  });
  return result ? result.problem : { code: "opening", message: "Another iPhone prototype is being opened right now. Try again in a minute." };
}

/** Apps in a simulator are processes of this Mac. */
function alive(/** @type {number} */ pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
