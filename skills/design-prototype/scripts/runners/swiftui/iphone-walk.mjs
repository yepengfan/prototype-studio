// Runs an iPhone prototype's walk in the simulator, with XCUITest: in light mode,
// dark mode and with larger text. Every further size of the prototype does the same
// in a simulator of its own, one after the other.
import fs from "node:fs";
import path from "node:path";
import { UserError, toPosix } from "../../lib/workspace.mjs";
import { compileErrors } from "./build.mjs";
import { withSimulator } from "./simulator.mjs";
import { run } from "./tools.mjs";
import { failurePictures } from "./walk.mjs";

/**
 * @typedef {import("./walk.mjs").Recording & { ignored?: string[], errors?: { message: string, file: string, line: number, crashed?: boolean, shot?: string, before?: string }[] }} Recording
 * @typedef {import("../index.mjs").Finding} Finding
 */

const LOOKS = { light: "test1Light", dark: "test2Dark", large: "test3Large" };
/** @typedef {keyof typeof LOOKS} Look */
/** A set is a look, and for a further size its name too: "dark-375x667". */
export const setsOf = (/** @type {import("../index.mjs").Prototype} */ info) => [undefined, ...(info.sizes ?? [])].flatMap((size) => Object.keys(LOOKS).map((look) => (size ? `${look}-${size}` : look)));
export const quickSets = ["light"];

/** @type {import("./walk.mjs").Recorder} */
export async function record(task, wanted) {
  /** @type {import("./walk.mjs").Recorded} */
  const all = { recordings: new Map(), errors: [], warnings: [], absent: [] };
  for (const size of new Set(wanted.map((set) => set.split("-")[1]))) {
    const looks = /** @type {Look[]} */ (wanted.filter((set) => set.split("-")[1] === size).map((set) => set.split("-")[0]));
    const { recordings, errors, warnings, absent } = await recordSize(task, size, looks);
    for (const [set, recording] of recordings) all.recordings.set(set, recording);
    all.errors.push(...errors);
    // Mostly the same ones in every size.
    all.warnings.push(...warnings.filter((w) => !all.warnings.some((o) => o.message === w.message)));
    all.absent.push(...absent.filter((a) => !all.absent.some((o) => o.kind === a.kind && o.name === a.name)));
    // Most mistakes show in every size, and the next one takes minutes.
    if (errors.length) break;
  }
  return all;
}

/** @returns {Promise<import("./walk.mjs").Recorded>} */
async function recordSize(/** @type {import("./walk.mjs").Task} */ { build, info, folder, dir, fixed }, /** @type {string | undefined} */ size, /** @type {Look[]} */ looks) {
  const cache = path.dirname(folder);
  const setOf = (/** @type {Look} */ look) => (size ? `${look}-${size}` : look);
  const { recordings, log, crashed } = await withSimulator(size, async ({ udid, restart }) => {
    const record = async (/** @type {Look[]} */ wanted) => {
      for (const look of wanted) fs.rmSync(path.join(folder, setOf(look)), { recursive: true, force: true });
      fs.mkdirSync(folder, { recursive: true });
      const results = path.join(cache, "result.xcresult");
      fs.rmSync(results, { recursive: true, force: true });
      const { code, out } = await run(
        "xcodebuild",
        ["test-without-building", "-destination", `id=${udid}`, "-resultBundlePath", results, "-collect-test-diagnostics", "never", ...wanted.map((look) => `-only-testing:Walk/PrototypeWalk/${LOOKS[look]}`), ...build.args],
        { env: { TEST_RUNNER_WALK_FOLDER: folder, TEST_RUNNER_WALK_LOCALE: info.locale ?? "en_US", TEST_RUNNER_WALK_SIZE: size ?? "", TEST_RUNNER_WALK_COMPONENTS: (info.components ?? []).map((c) => c.name).join(",") }, timeout: 900_000 },
      );
      fs.rmSync(results, { recursive: true, force: true });
      const recordings = new Map(wanted.flatMap((look) => read(path.join(folder, setOf(look)), look)));
      addUnrecorded(recordings, wanted, code, out);
      return { out, recordings };
    };
    const started = Date.now();
    const result = await record(looks);
    // A busy Mac can stop the test runner, which leaves no recording, or crash the app inside
    // Apple's own code. A mistake in the prototype comes back every time, so try once more.
    const unfinished = looks.filter((look) => !result.recordings.has(look) || result.recordings.get(look)?.errors?.some((e) => e.crashed));
    const wrong = (/** @type {Map<Look, Recording>} */ recordings) => [...recordings.values()].some((r) => r.errors?.some((e) => !e.crashed));
    let crashed = false;
    if (unfinished.length && !wrong(result.recordings)) {
      crashed = [...result.recordings.values()].some((r) => r.errors);
      console.error(`The ${crashed ? "app" : "simulator"} stopped during the walk (${unfinished.map(setOf).join(", ")}). Restarting the simulator and trying again ...${crashed ? "" : `\n${reason(result.out)}`}`);
      await restart();
      const again = await record(unfinished);
      for (const [look, recording] of again.recordings) result.recordings.set(look, recording);
      if (unfinished.some((look) => !again.recordings.has(look)) && ![...again.recordings.values()].some((r) => r.errors)) throw new UserError(`The walk stopped twice in the simulator:\n${reason(again.out)}`);
    }
    // The simulator once accepted dark mode and stayed light, so look at the picture itself.
    if (!fixed && stuck(result.recordings)) {
      console.error("Dark mode did not take effect. Restarting the simulator and trying again ...");
      await restart();
      const again = await record(["light", "dark"]);
      for (const [look, recording] of again.recordings) result.recordings.set(look, recording);
    }
    const log = await appLog(udid, started);
    return { recordings: result.recordings, log, crashed };
  });

  /** @type {Finding[]} */
  const errors = [];
  /** @type {Finding[]} */
  const warnings = [];
  for (const [look, { errors: problems = [] }] of recordings) {
    const set = setOf(look);
    const at = (/** @type {string | undefined} */ shot) => (shot && fs.existsSync(path.join(folder, set, shot)) ? path.join(folder, set, shot) : undefined);
    for (const error of problems) {
      const crash = error.crashed ? log.crash : "";
      errors.push({ ...(error.file ? { file: toPosix(path.relative(dir, error.file)), line: error.line } : {}), rule: "walk", message: `[${set}] ${error.message}${crash ? `\n    ${crash}` : ""}${failurePictures(at(error.shot), at(error.before))}` });
    }
  }
  const ignored = new Set([...recordings.values()].flatMap((r) => r.ignored ?? []));
  if (crashed && !errors.length) warnings.push({ rule: "walk", message: `The app stopped once and worked the second time. A busy Mac can cause that; if it comes back, look at the page.${log.crash ? ` ${log.crash}` : ""}` });
  for (const name of ignored) warnings.push({ rule: "walk", message: `"${name}" did nothing the first time and worked the second. A busy simulator can lose a tap, or need a longer hold before a drag; if this comes back, look at the page or the hold.` });
  return { recordings: new Map([...recordings].map(([look, recording]) => [setOf(look), recording])), errors, warnings, absent: log.absent };
}

/**
 * Failures that only xcodebuild knows of, such as one after the end of the walk. A set
 * without a recording is left alone: it did not finish, and is tried again.
 * Exported for the tests.
 */
export function addUnrecorded(/** @type {Map<Look, Recording>} */ recordings, /** @type {Look[]} */ wanted, /** @type {number | null} */ code, /** @type {string} */ out) {
  const clean = [...recordings].filter(([, r]) => !r.errors);
  for (const [look, recording] of clean) {
    if (!out.includes(` ${LOOKS[look]}]' failed`)) continue;
    const said = compileErrors(out).filter((e) => e.message.includes(` ${LOOKS[look]}] : `));
    recording.errors = said.length ? said.map((e) => ({ ...e, message: e.message.replace(/^-\[.*?\] : /, "") })) : [{ message: `The test failed:\n${reason(out)}`, file: "", line: 0 }];
  }
  if (code && clean.length === wanted.length && clean.every(([, r]) => !r.errors)) clean[0][1].errors = [{ message: `xcodebuild says that the walk failed:\n${reason(out)}`, file: "", line: 0 }];
}

/** The lines of xcodebuild's output that say why it stopped. */
const reason = (/** @type {string} */ out) => {
  const lines = out.split("\n").filter((line) => !/^objc\[/.test(line) && /error:|crash|unexpected exit|timed out|failed to|\*\* /i.test(line));
  return (lines.length ? [...new Set(lines)].slice(0, 12).map((line) => line.slice(0, 300)).join("\n") : out.trim()).slice(-1500);
};

/** @returns {[Look, Recording][]} */
function read(/** @type {string} */ folder, /** @type {Look} */ look) {
  const file = path.join(folder, "walk.json");
  return fs.existsSync(file) ? [[look, JSON.parse(fs.readFileSync(file, "utf8"))]] : [];
}

function stuck(/** @type {Map<Look, Recording>} */ recordings) {
  const [light, dark] = [recordings.get("light"), recordings.get("dark")];
  return Boolean(light && dark && !light.errors && !dark.errors && light.brightness - dark.brightness < 0.1);
}

/** Icons, colours and images the app asked for in vain, and the reason of a crash, from the simulator's log. */
async function appLog(/** @type {string} */ udid, /** @type {number} */ started) {
  const { out } = await run("xcrun", ["simctl", "spawn", udid, "log", "show", "--start", `@${Math.floor(started / 1000)}`, "--style", "compact", "--predicate", 'process == "Prototype" AND (eventMessage BEGINSWITH "No " OR eventMessage CONTAINS "Fatal error" OR eventMessage CONTAINS "Terminating app")'], { timeout: 60_000 });
  const absent = new Map([...out.matchAll(/No (symbol|color|image) named '([^']+)' found/g)].map(([text, kind, name]) => [text, { kind, name }]));
  const crash = /(?:Fatal error|Terminating app).*/.exec(out)?.[0].slice(0, 500) ?? "";
  return { absent: [...absent.values()], crash };
}
