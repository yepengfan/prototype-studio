#!/usr/bin/env node
// Command line entry point. Output is written for the calling agent.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { askFirst, describeFound, readChoice, saveChoice, unconfirmed } from "./lib/choices.mjs";
import { describeKnown } from "./lib/components.mjs";
import { describeHandover, recordAdded } from "./lib/handover.mjs";
import { addAnswer } from "./lib/questions.mjs";
import { advice, describe, toHandOver } from "./lib/report.mjs";
import { readHistory, resubmit, statusOf } from "./lib/reviews.mjs";
import { startCollection } from "./lib/server.mjs";
import { markTold, requestsOf, stopWaiting, waitForNews } from "./lib/waiting.mjs";
import {
  UserError, WORKSPACE_DIR, assertId, findProject, infoWarnings, listPrototypeIds, listSystems, markChecked, projectSystem, prototypeDir, readPrototype, readSystem, revisionOf, skillVersion, workspaceAt, writeJson,
} from "./lib/workspace.mjs";
import { allRunners, runnerFor } from "./runners/index.mjs";

const HELP = `Usage: node proto.mjs <command> [--project <dir>]
       node proto.mjs --version

  systems                          List design systems that fit this project, with a recommendation
  add-system shadcn | paper | apple [--platform swiftui-mac]
                                   Set up a public library, or Apple's SwiftUI components for iPhone or the Mac
  add-system npm --platform web|mobile --package <name> [--with <peer> ...]
                                   Use any npm library that ships types
  find --platform web|mobile|swiftui|swiftui-mac [--dir <folder> ...] [--style <css>] [--all]
                                   This project's own components: which can be used, which cannot and why.
                                   SwiftUI builds the project's packages for it, which takes up to some minutes.
                                   --all: also name the parts that are no components by themselves
  confirm <system> <Name ...> | --all | --none [--remove <Name> ...] [--library <system>]
                                   Record which of them the user chose, and the library that fills the gaps
  components <system> [Name ...] [--all]
                                   Real components and style variables, or the parameters of some.
                                   Also before the user has chosen, to explain them
  create <id> --name <text> --platform web|mobile|swiftui|swiftui-mac --system <system>
  check <id> [--static | --light]  Check components, build, walk the flow, take screenshots
                                   --static: no walk, no screenshots. --light: SwiftUI in light mode only,
                                   for the Mac in a small window.
                                   Only a full check puts a prototype in the collection.
  open <id>                        Open a checked iPhone or Mac prototype for real on this Mac, when the user asks.
                                   An iPhone prototype opens in the simulator; the first time takes up to two minutes
  serve | stop                     Start the collection page and print its address, or stop it
  wait [--minutes <n>]             Wait until the user sends a question, a review or an approval on the page,
                                   print it and end. Gives up after 110 minutes. SKILL.md says when to use it
  reviews [id]                     What the user wants changed, with every comment, and open questions
  answer <id> <question> --text <text> [--suggest <text>]
                                   Answer a question on the page, and propose a change if the screen is unclear
  resubmit <id> --note <text>      Return a revised prototype to the user for review
  handover <id>                    What to propose to the project after the user approved a prototype with new components
  handover <id> --added <Name> [--as <NameInTheProject>] [--file <path>]
                                   Record that one of them is in the project's code now. It is looked up there
  storage [--clean [--shared]]     Space used by SwiftUI build files, kept apps and simulators. --clean removes this project's.
                                   --shared: also the simulators and the files of other projects, when the user says so.
                                   Only simulators this skill made are ever changed or removed
  storage --adopt <id>             Hand a simulator from version 0.3.3 or older to the skill, when the user says so`;

const OPTIONS = /** @type {const} */ ({
  project: { type: "string" },
  platform: { type: "string" },
  system: { type: "string" },
  name: { type: "string" },
  note: { type: "string" },
  text: { type: "string" },
  suggest: { type: "string" },
  minutes: { type: "string" },
  package: { type: "string" },
  dir: { type: "string", multiple: true },
  style: { type: "string", multiple: true },
  with: { type: "string", multiple: true },
  library: { type: "string" },
  remove: { type: "string", multiple: true },
  all: { type: "boolean" },
  none: { type: "boolean" },
  clean: { type: "boolean" },
  shared: { type: "boolean" },
  adopt: { type: "string" },
  added: { type: "string" },
  as: { type: "string" },
  file: { type: "string" },
  static: { type: "boolean" },
  light: { type: "boolean" },
  foreground: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean" },
});

function readArgs() {
  try {
    return parseArgs({ allowPositionals: true, options: OPTIONS });
  } catch (error) {
    console.error(`${/** @type {Error} */ (error).message.split(". ")[0]}.\n\n${HELP}`);
    process.exit(2);
  }
}

const { values, positionals } = readArgs();
const [command, ...args] = positionals;
const ws = workspaceAt(values.project ?? findProject(process.cwd()));
const serverFile = path.join(ws.cache, "server.json");

const VERSION = skillVersion(fileURLToPath(new URL("../", import.meta.url)));

/** @type {Record<import("./runners/index.mjs").OpenStep, string>} */
const OPENING = {
  build: "Building the app again, about a minute ...",
  create: "Making a simulator for opening prototypes, only the first time, half a minute to two minutes ...",
  start: "Starting the simulator, up to half a minute ...",
  launch: "Opening the app ...",
};

const requireArg = (/** @type {string | undefined} */ value, /** @type {string} */ what) => {
  if (!value) throw new UserError(`Missing ${what}.\n\n${HELP}`);
  return value;
};

/** @type {Record<string, () => unknown>} */
const commands = {
  async systems() {
    if (values.platform) runnerFor(values.platform);
    const options = (await Promise.all(allRunners().map((r) => r.discoverSystems(ws)))).flat().filter((o) => !values.platform || o.platform === values.platform);
    console.log(`Design systems for ${ws.project}\nShow these to the user and let them choose.\n`);
    for (const o of options) console.log(`${o.recommended ? "* " : "  "}[${o.platform}] ${o.label}${o.note ? ` (${o.note})` : ""}\n      ${o.command}`);
    console.log("\n* recommended for that platform");
  },

  async "add-system"() {
    const kind = requireArg(args[0], "design system");
    if (kind === "project" && !values.platform) throw new UserError("Say which platform the components are for: find --platform web, mobile, swiftui or swiftui-mac");
    const runner = values.platform ? runnerFor(values.platform) : (allRunners().find((r) => r.kinds.includes(kind)) ?? allRunners()[0]);
    const id = await runner.addSystem(ws, kind, { ...values, ...(kind === "project" ? { id: projectSystem(ws, values.platform ?? "") } : {}) });
    const system = readSystem(ws, id);
    console.log(`Ready: "${id}" (${system.name}, ${system.platform}). Settings: ${WORKSPACE_DIR}/systems/${id}/system.json\nNext: ${unconfirmed(ws, system) ? "find" : "components"} ${id}`);
  },

  async find() {
    const known = args[0] ? readSystem(ws, args[0]) : null;
    const platform = known?.platform ?? requireArg(values.platform, "--platform: web, mobile, swiftui or swiftui-mac");
    const runner = runnerFor(platform);
    if (known && known.kind !== "project") throw new UserError(`"${known.id}" is a public library. Every component of it may be used; see: components ${known.id}`);
    const id = known?.id ?? projectSystem(ws, platform);
    const started = Date.now();
    if (!runner.preview) console.error("Building the project's packages to read them. The first time takes from half a minute to some minutes ...");
    // Look for component folders again, unless someone named them on purpose.
    const refresh = Boolean(values.dir) || Boolean(listSystems(ws).find((s) => s.id === id)?.discovered);
    await runner.addSystem(ws, "project", { ...values, platform, id, refresh });
    const system = readSystem(ws, id);
    const { components, notes, left } = await runner.findComponents(ws, id);
    const choice = readChoice(ws, id);
    console.log(describeFound(system, components, choice, notes, values.all));
    if (left) console.log(`\nThis took ${Math.round((Date.now() - started) / 1000)} seconds. ${left}`);
    if (!choice)
      console.log(
        `\n${system.confirm ? "" : "Set up before version 0.2.0, so prototypes may use all of these until the user chooses.\n"}Show the user this list, also what cannot be used and why, and let them choose. To explain one: components ${id} <Name>. Then record it once for this project:\n  confirm ${id} <Name ...>    or: confirm ${id} --all`,
      );
    else console.log(`\nThe user chose on ${choice.at.slice(0, 10)}. Do not ask again, except about components marked [new].`);
  },

  async confirm() {
    const id = requireArg(args[0], "design system, as find names it");
    const system = readSystem(ws, id);
    if (system.kind !== "project") throw new UserError(`"${id}" is a public library; there is nothing to confirm.`);
    const runner = runnerFor(system.platform);
    if (values.library) await runner.setLibrary(ws, id, values.library);
    const { components } = await runner.findComponents(ws, id);
    if (!values.library || args.length > 1 || values.all || values.none || values.remove) {
      const { use, leave } = saveChoice(ws, system, components, { names: args.slice(1), all: values.all, none: values.none, remove: values.remove });
      console.log(`Prototypes may use ${use.length}: ${use.join(", ") || "none"}\nLeft out: ${leave.join(", ") || "none"}\nSaved in ${WORKSPACE_DIR}/systems/${id}/choice.json. Commit it, so nobody has to ask again.`);
    }
    if (values.library) console.log(`"${values.library}" fills the gaps of "${id}".`);
    console.log(`Next: components ${id}`);
  },

  async components() {
    const id = requireArg(args[0], "design system");
    const { platform } = readSystem(ws, id);
    console.log(await runnerFor(platform).describeComponents(ws, id, args.slice(1), values.all));
    // So that nobody invents one that another prototype already has.
    const known = args.length > 1 ? "" : describeKnown(ws, platform);
    if (known) console.log(`\n${known}`);
  },

  create() {
    const id = assertId(requireArg(args[0], "prototype id"));
    const platform = requireArg(values.platform, "--platform (ask the user if they did not say)");
    const runner = runnerFor(platform);
    const system = readSystem(ws, requireArg(values.system, "--system"));
    if (system.platform !== platform) throw new UserError(`${system.name} is a ${system.platform} design system; it does not fit platform "${platform}". Tell the user and let them choose again.`);
    if (fs.existsSync(path.join(prototypeDir(ws, id), "prototype.json"))) throw new UserError(`"${id}" already exists. Edit it in place, or choose another id.`);
    /** @type {import("./lib/workspace.mjs").Prototype} */
    const info = { id, name: values.name ?? id, description: "", platform, system: system.id, pages: [{ id: "home", title: "Home" }], flow: [], missing: [] };
    if (unconfirmed(ws, system)) throw new UserError(askFirst(system.id));
    const why = runner.unavailable();
    if (why) throw new UserError(why);
    runner.prepare(ws);
    writeJson(path.join(prototypeDir(ws, id), "prototype.json"), info);
    runner.create(ws, info);
    console.log(`Created ${path.join(ws.dir, id)}\nFill in prototype.json, ${runner.files.join(", ")}, then run: check ${id}`);
  },

  async check() {
    const info = readPrototype(ws, requireArg(args[0], "prototype id"));
    const runner = runnerFor(info.platform);
    if (readSystem(ws, info.system).platform !== info.platform) throw new UserError(`"${info.system}" does not fit platform "${info.platform}".`);
    const why = runner.unavailable();
    if (why) throw new UserError(why);
    if (values.light && !runner.quickNote) throw new UserError(`--light is only for SwiftUI. Run: check ${info.id}`);
    runner.prepare(ws);
    const report = (/** @type {import("./runners/index.mjs").Findings} */ found) => {
      for (const [mark, list] of /** @type {const} */ ([["ERROR", found.errors], ["warn ", found.warnings]]))
        for (const f of list) console.log(`${mark} ${f.file ? `${path.posix.join(info.id, f.file)}:${f.line}  ` : ""}${f.rule}: ${f.message}`);
      return found.errors.length;
    };
    const found = await runner.check(ws, info);
    const failed = report({ ...found, warnings: [...found.warnings, ...infoWarnings(info, Boolean(runner.preview)).map((message) => ({ rule: "how-to", message }))] });
    if (failed) return fail(`\nComponent check failed with ${failed} error(s).`);
    console.log("Component check passed.");
    if (values.static) return;
    const walked = await runner.walk(ws, info, { quick: Boolean(values.light) });
    if (report(walked)) return fail(`\nWalkthrough failed. Nothing was added to the collection.`);
    if (values.light) return console.log(`Quick walkthrough passed (${runner.quickNote}). Look at the screenshots:\n${walked.screens.map((s) => `  ${s}`).join("\n")}\nThe collection is unchanged. When you are done, run the full check: check ${info.id}`);
    markChecked(ws, info.id);
    console.log(`Walkthrough passed. Look at every screenshot before you show the user:\n${walked.screens.map((s) => `  ${s}`).join("\n")}`);
    console.log(`"${info.id}" is in the collection (${statusOf(readHistory(ws, info.id), revisionOf(ws, info.id))}).`);
  },

  async open() {
    const info = readPrototype(ws, requireArg(args[0], "prototype id"));
    const { open } = runnerFor(info.platform);
    if (!open) throw new UserError(`Only iPhone and Mac prototypes open as an app. Show the user "${info.id}" in the collection: serve`);
    const phone = info.platform === "swiftui";
    const { built } = await open(ws, info, (step) => void (phone && console.error(OPENING[step])));
    console.log(`"${info.name}" is open ${phone ? "in the iPhone simulator " : ""}on this Mac${built ? ", built again from the same files" : ""}. It is the version in the collection's pictures. ${phone ? "The user can close its window at any time. The simulator shuts down by itself." : "The user closes it like any other app."}`);
  },

  async serve() {
    const running = await findServer();
    if (running && running.version === VERSION) return console.log(`Collection: ${running.url}`);
    // Started by another version of the skill: replace it.
    if (running) await stopServer(running.pid);
    // Only what the prototypes here need: reviewing SwiftUI takes neither npm packages nor Xcode.
    const used = new Set(listPrototypeIds(ws).flatMap((id) => platformOf(id) ?? []));
    for (const runner of allRunners()) if (runner.preview && runner.platforms.some((p) => used.has(p))) runner.prepare(ws);
    if (values.foreground) {
      // A stable port per project keeps bookmarks working.
      const port = 41000 + (createHash("sha256").update(ws.project).digest().readUInt16BE(0) % 4000);
      const server = await startCollection(ws, port);
      writeJson(serverFile, { url: server.url, pid: process.pid, version: VERSION });
      console.log(`Collection: ${server.url}`);
      const stop = () => {
        fs.rmSync(serverFile, { force: true });
        process.exit(0);
      };
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
      return;
    }
    fs.mkdirSync(ws.cache, { recursive: true });
    const log = fs.openSync(path.join(ws.cache, "server.log"), "w");
    const self = fileURLToPath(import.meta.url);
    spawn(process.execPath, [self, "serve", "--foreground", "--project", ws.project], { detached: true, stdio: ["ignore", log, log] }).unref();
    for (let i = 0; i < 50; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const started = await findServer();
      if (started) return console.log(`Collection: ${started.url}`);
    }
    throw new UserError(`The server did not start. See ${path.join(ws.cache, "server.log")}, or run: serve --foreground`);
  },

  async stop() {
    await stopWaiting(ws);
    const running = await findServer();
    if (!running) return console.log("Not running.");
    await stopServer(running.pid);
    console.log("Stopped.");
  },

  async wait() {
    const minutes = Number(values.minutes ?? 110);
    if (!(minutes > 0)) throw new UserError("--minutes must be a number above 0.");
    if (!(await findServer())) throw new UserError("The collection page is not running, so nobody can send anything. Run: serve");
    const result = await waitForNews(ws, minutes);
    if (result.end !== "news")
      return console.log({
        time: `Nothing came in ${minutes} minutes, so nobody is waiting any more and the page says so. Do not start again by yourself; the user can tell you when there is something.`,
        stopped: "Ended, because the collection page was stopped.",
        replaced: "Ended, because another wait has taken over for this project.",
        alone: "Ended, because the program that started this is gone and nobody would hear the news.",
      }[result.end]);
    console.log("The user sent something. If you are woken when a background command ends, start wait again first, so you also hear what comes next.\n");
    for (const { id, requests } of result.news) console.log(`${describe(ws, id, requests)}\n`);
    console.log(advice(result.news.flatMap((n) => n.requests), toHandOver(ws, result.news.map((n) => n.id))));
    markTold(ws, result.news);
  },

  reviews() {
    const ids = args[0] ? [assertId(args[0])] : listPrototypeIds(ws);
    const found = ids
      .map((id) => ({ id, requests: requestsOf(readHistory(ws, id)).filter(({ entry }) => !("verdict" in entry) || entry.verdict === "changes") }))
      .filter(({ requests }) => args[0] || requests.length);
    const waiting = toHandOver(ws, ids);
    if (!found.length) return console.log(["Nothing needs changes, and no question is open.", ...waiting].join("\n"));
    // The whole history of what needs changes, or of the one prototype asked for.
    for (const { id, requests } of found) console.log(`${describe(ws, id, args[0] ? undefined : requests)}\n`);
    console.log(advice(found.flatMap((f) => f.requests), waiting));
    markTold(ws, found);
  },

  answer() {
    const id = requireArg(args[0], "prototype id");
    const question = requireArg(args[1], "question, such as q1");
    addAnswer(ws, id, question, values);
    console.log(`The answer to ${question} is on the page of "${id}".`);
  },

  async handover() {
    const id = requireArg(args[0], "prototype id");
    if (values.added === undefined) {
      console.log(await describeHandover(ws, id));
      markTold(ws, [{ id, requests: requestsOf(readHistory(ws, id)).filter(({ entry }) => "verdict" in entry) }]);
    } else console.log(await recordAdded(ws, id, { added: values.added, as: values.as, file: values.file }));
  },

  resubmit() {
    const id = requireArg(args[0], "prototype id");
    resubmit(ws, id, values.note ?? "");
    console.log(`"${id}" is waiting for the user's review again.`);
  },

  async storage() {
    if (values.adopt !== undefined) {
      const runner = allRunners().find((r) => r.storage?.adopt);
      const why = runner?.unavailable();
      if (why) throw new UserError(why);
      return console.log(`The skill now uses the simulator ${await runner?.storage?.adopt?.(values.adopt)}. It may change and delete it.`);
    }
    if (values.shared && !values.clean) throw new UserError("--shared goes with --clean. To see what is shared, run: storage");
    const used = async () => {
      const each = await Promise.all(allRunners().map((r) => r.storage?.use(ws)));
      return { own: each.flatMap((u) => u?.own ?? []), shared: each.flatMap((u) => u?.shared ?? []), alone: each.flatMap((u) => u?.alone ?? []) };
    };
    const show = (/** @type {string} */ title, /** @type {string[]} */ lines) => lines.length && console.log([title, ...lines.map((line) => `  ${line}`)].join("\n"));
    const before = await used();
    if (values.clean) {
      show("Removing this project's files:", before.own);
      if (values.shared) show("Removing what all projects on this Mac share:", before.shared);
      for (const { storage } of allRunners()) await storage?.clean(ws, Boolean(values.shared));
      console.log("Done. Prototypes, pictures and reviews are untouched; the next SwiftUI check makes what it needs again.");
    }
    const { own, shared, alone } = values.clean ? await used() : before;
    if (values.clean) show("Still there for this project:", own);
    else if (own.length) show("Only for this project, removed by storage --clean:", own);
    else console.log("This project keeps nothing outside its folder.");
    show(`Shared by all projects on this Mac${values.clean ? ", and still there" : ", kept by storage --clean"}:`, shared);
    if (shared.length && !values.shared)
      console.log("To remove that too: storage --clean --shared. Ask the user first, because it reaches other projects: each of them makes its simulator and build files again at its next check, which takes minutes, and its \"Open the app\" builds again or, if the files have changed since the pictures, needs a new check.");
    show("Left alone, because nothing shows that this skill made it:", alone.map((each) => `the simulator ${each}`));
  },
};

/** Without validating it: one broken prototype must not stop the collection. */
function platformOf(/** @type {string} */ id) {
  try {
    return readPrototype(ws, id).platform;
  } catch {
    return null;
  }
}

function fail(/** @type {string} */ message) {
  console.log(message);
  process.exitCode = 1;
}

/**
 * This project's running server, if any.
 * @returns {Promise<{ url: string, pid: number, version?: string } | null>}
 */
async function findServer() {
  if (!fs.existsSync(serverFile)) return null;
  try {
    const server = JSON.parse(fs.readFileSync(serverFile, "utf8"));
    const response = await fetch(`${server.url}api/collection`, { signal: AbortSignal.timeout(2000) });
    const { project } = await response.json();
    return project === path.basename(ws.project) ? server : null;
  } catch {
    return null;
  }
}

/** Returns once the server is gone, so its port is free again. */
async function stopServer(/** @type {number} */ pid) {
  process.kill(pid, "SIGTERM");
  for (let i = 0; i < 50 && (await findServer()); i++) await new Promise((resolve) => setTimeout(resolve, 100));
}

try {
  if (values.version) console.log(VERSION);
  else if (values.help || !command) console.log(HELP);
  else if (!Object.hasOwn(commands, command)) throw new UserError(`Unknown command "${command}".\n\n${HELP}`);
  else await commands[command]();
} catch (error) {
  if (!(error instanceof UserError)) throw error;
  console.error(error.message);
  process.exitCode = 2;
}
