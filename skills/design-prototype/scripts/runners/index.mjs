// The platform boundary. Core code (workspace, reviews, server, CLI) only talks
// to a runner through this interface; everything React or browser specific
// lives in ./browser, everything Xcode specific in ./swiftui.
import { UserError } from "../lib/workspace.mjs";
import * as browser from "./browser/index.mjs";
import { iphone, mac } from "./swiftui/index.mjs";

/**
 * @typedef {import("../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../lib/workspace.mjs").Prototype} Prototype
 * @typedef {import("../lib/choices.mjs").Component} Component
 * @typedef {{ file?: string, line?: number, rule: string, message: string }} Finding  `file` is relative to the prototype.
 * @typedef {{ errors: Finding[], warnings: Finding[] }} Findings
 * @typedef {"build" | "create" | "start" | "launch"} OpenStep
 * @typedef {{ label: string, command: string, platform: string, note?: string, recommended?: boolean }} SystemOption
 *
 * @typedef {object} Runner
 * @property {string[]} platforms  Platform names this runner can prototype.
 * @property {string[]} kinds  Design systems it can set up: names for `add-system`.
 * @property {string[]} files  What the agent writes for a prototype, next to prototype.json.
 * @property {() => string | null} unavailable  Why it cannot work on this machine, or null. Reviewing always works.
 * @property {(ws: Workspace) => void} prepare  Create or refresh what prototypes need before a preview or a check.
 * @property {(ws: Workspace) => Promise<SystemOption[]>} discoverSystems  Design systems on offer for this project.
 * @property {(ws: Workspace, kind: string, options: Record<string, any>) => Promise<string>} addSystem  Set one up; returns its id.
 * @property {(ws: Workspace, systemId: string, libraryId: string) => Promise<void>} setLibrary  Let a public system fill the gaps of the project's own.
 * @property {(ws: Workspace, systemId: string) => Promise<{ components: Component[], notes: string[], left?: string }>} findComponents  The project's own components, usable or not. `left`: what reading them leaves on the disk, in words.
 * @property {(ws: Workspace, systemId: string, names: string[], all?: boolean) => Promise<string>} describeComponents  Real components, their parameters and tokens.
 * @property {(ws: Workspace, systemId: string, file: string, name: string) => Promise<string[] | null>} parametersOf
 *   Parameters of one component in a file of a prototype or of the project, such as "max?: number". Null when they cannot be read.
 * @property {(ws: Workspace, info: Prototype) => void} create  Write the starter files.
 * @property {(ws: Workspace, info: Prototype) => Promise<Findings>} check  Check against the real components, without running anything.
 * @property {(ws: Workspace, info: Prototype, options: { quick: boolean }) => Promise<Findings & { screens: string[] }>} walk
 *   Drive the flow and take screenshots. `quick` covers less, for use while iterating, and leaves the collection's screenshots alone.
 * @property {string} [quickNote]  What a quick walk covers. Missing when there is none.
 * @property {(ws: Workspace, info: Prototype) => Promise<string>} [preview]
 *   Build if stale; returns a folder with index.html. Without it, the user reviews clickable screenshots from the walk.
 * @property {(ws: Workspace, info: Prototype, say?: (step: OpenStep) => void) => Promise<{ built: boolean }>} [open]
 *   Start the prototype as a real app on this machine, exactly the version in the screenshots. Only ever on a person's request.
 *   Fails with an error that has a `code` for the review page. `say` hears what takes long.
 * @property {() => string | null} [cannotOpen]  The code of the reason why no prototype can be opened on this machine.
 * @property {{ use: (ws: Workspace) => Promise<{ own: string[], shared: string[], alone?: string[] }>, clean: (ws: Workspace, shared: boolean) => Promise<void>, adopt?: (id: string) => Promise<string> }} [storage]
 *   Space used outside the project: this project's `own`, what it has in common with others, and what is left `alone` because
 *   nothing shows that the skill made it. `clean` removes this project's, and the rest of what the skill made only with `shared`. `adopt` hands it something it cannot prove to have made.
 */

/** @type {Runner[]} */
const RUNNERS = [browser, iphone, mac];
const NOT_YET = ["compose"];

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
