// The platform boundary. Core code (workspace, reviews, server, CLI) only talks
// to a runner through this interface; everything React or browser specific
// lives in ./browser.
import { UserError } from "../lib/workspace.mjs";
import * as browser from "./browser/index.mjs";

/**
 * @typedef {import("../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../lib/workspace.mjs").Prototype} Prototype
 * @typedef {{ file?: string, line?: number, rule: string, message: string }} Finding
 * @typedef {{ errors: Finding[], warnings: Finding[] }} Findings
 * @typedef {{ label: string, command: string, platform: string, note?: string, recommended?: boolean }} SystemOption
 *
 * @typedef {object} Runner
 * @property {string[]} platforms  Platform names this runner can prototype.
 * @property {(ws: Workspace) => void} prepare  Create or refresh the workspace tooling.
 * @property {(ws: Workspace) => SystemOption[]} discoverSystems  Design systems on offer for this project.
 * @property {(ws: Workspace, kind: string, options: Record<string, any>) => string} addSystem  Set one up; returns its id.
 * @property {(ws: Workspace, systemId: string, names: string[]) => Promise<string>} describeComponents  Real components, props and tokens.
 * @property {(ws: Workspace, info: Prototype) => void} create  Write the starter files.
 * @property {(ws: Workspace, info: Prototype) => Promise<Findings>} check  Static check against the real exports.
 * @property {(ws: Workspace, info: Prototype) => Promise<string>} build  Build if stale; returns a folder with index.html.
 * @property {(ws: Workspace, info: Prototype) => Promise<Findings & { screens: string[] }>} walk  Drive the flow and take screenshots.
 */

/** @type {Runner[]} */
const RUNNERS = [browser];
const NOT_YET = ["swiftui", "compose"];

export function runnerFor(/** @type {string} */ platform) {
  const runner = RUNNERS.find((r) => r.platforms.includes(platform));
  if (runner) return runner;
  const known = RUNNERS.flatMap((r) => r.platforms).join(", ");
  throw new UserError(
    NOT_YET.includes(platform?.toLowerCase())
      ? `${platform} is not supported yet. Tell the user so; do not imitate it with similar components. Supported: ${known}.`
      : `Unknown platform "${platform}". Supported: ${known}. If the user did not say which, ask.`,
  );
}

export const allRunners = () => RUNNERS;
