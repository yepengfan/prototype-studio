#!/usr/bin/env node
// Command line entry point. Output is written for the calling agent.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readHistory, resubmit, statusOf } from "./lib/reviews.mjs";
import { startCollection } from "./lib/server.mjs";
import {
  UserError, WORKSPACE_DIR, assertId, findProject, listPrototypeIds, markChecked, prototypeDir, readPrototype, readSystem, revisionOf, workspaceAt, writeJson,
} from "./lib/workspace.mjs";
import { allRunners, runnerFor } from "./runners/index.mjs";

const HELP = `Usage: node proto.mjs <command> [--project <dir>]
       node proto.mjs --version

  systems                          List design systems that fit this project, with a recommendation
  add-system shadcn | paper        Set up a public library
  add-system project --platform web|mobile --dir <folder> [--dir ...] [--style <css>]
                                   Use this project's own components, read in place
  add-system npm --platform web|mobile --package <name> [--with <peer> ...]
                                   Use any npm library that ships types
  components <system> [Name ...]   Real components and style variables, or the props of some
  create <id> --name <text> --platform web|mobile --system <system>
  check <id> [--static]            Check components, build, walk the flow, take screenshots
  serve | stop                     Start the collection page and print its address, or stop it
  reviews [id]                     Prototypes the user wants changed, with every comment
  resubmit <id> --note <text>      Return a revised prototype to the user for review`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    project: { type: "string" },
    platform: { type: "string" },
    system: { type: "string" },
    name: { type: "string" },
    note: { type: "string" },
    package: { type: "string" },
    dir: { type: "string", multiple: true },
    style: { type: "string", multiple: true },
    with: { type: "string", multiple: true },
    static: { type: "boolean" },
    foreground: { type: "boolean" },
    help: { type: "boolean", short: "h" },
    version: { type: "boolean" },
  },
});
const [command, ...args] = positionals;
const ws = workspaceAt(values.project ?? findProject(process.cwd()));
const serverFile = path.join(ws.cache, "server.json");

// SKILL.md holds the only copy of the version; releases are tagged from it.
const VERSION = fs.readFileSync(new URL("../SKILL.md", import.meta.url), "utf8").match(/^ {2}version: "([^"]+)"/m)?.[1];

const requireArg = (/** @type {string | undefined} */ value, /** @type {string} */ what) => {
  if (!value) throw new UserError(`Missing ${what}.\n\n${HELP}`);
  return value;
};

/** @type {Record<string, () => unknown>} */
const commands = {
  systems() {
    if (values.platform) runnerFor(values.platform);
    const options = allRunners().flatMap((r) => r.discoverSystems(ws)).filter((o) => !values.platform || o.platform === values.platform);
    console.log(`Design systems for ${ws.project}\nShow these to the user and let them choose.\n`);
    for (const o of options) console.log(`${o.recommended ? "* " : "  "}[${o.platform}] ${o.label}${o.note ? ` (${o.note})` : ""}\n      ${o.command}`);
    console.log("\n* recommended for that platform");
  },

  "add-system"() {
    const kind = requireArg(args[0], "design system");
    if (values.platform) runnerFor(values.platform);
    const id = allRunners()[0].addSystem(ws, kind, values);
    const system = readSystem(ws, id);
    console.log(`Ready: "${id}" (${system.name}, ${system.platform}). Settings: ${WORKSPACE_DIR}/systems/${id}/system.json\nNext: components ${id}`);
  },

  async components() {
    const id = requireArg(args[0], "design system");
    console.log(await runnerFor(readSystem(ws, id).platform).describeComponents(ws, id, args.slice(1)));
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
    runner.prepare(ws);
    writeJson(path.join(prototypeDir(ws, id), "prototype.json"), info);
    runner.create(ws, info);
    console.log(`Created ${path.join(ws.dir, id)}\nFill in prototype.json, the pages, data.ts and walk.mjs, then run: check ${id}`);
  },

  async check() {
    const info = readPrototype(ws, requireArg(args[0], "prototype id"));
    const runner = runnerFor(info.platform);
    if (readSystem(ws, info.system).platform !== info.platform) throw new UserError(`"${info.system}" does not fit platform "${info.platform}".`);
    runner.prepare(ws);
    const report = (/** @type {import("./runners/index.mjs").Findings} */ found) => {
      for (const [mark, list] of /** @type {const} */ ([["ERROR", found.errors], ["warn ", found.warnings]]))
        for (const f of list) console.log(`${mark} ${f.file ? `${info.id}/${f.file}:${f.line}  ` : ""}${f.rule}: ${f.message}`);
      return found.errors.length;
    };
    const failed = report(await runner.check(ws, info));
    if (failed) return fail(`\nComponent check failed with ${failed} error(s).`);
    console.log("Component check passed.");
    if (values.static) return;
    const walked = await runner.walk(ws, info);
    if (report(walked)) return fail(`\nWalkthrough failed. Nothing was added to the collection.`);
    markChecked(ws, info.id);
    console.log(`Walkthrough passed. Look at every screenshot before you show the user:\n${walked.screens.map((s) => `  ${s}`).join("\n")}`);
    console.log(`"${info.id}" is in the collection (${statusOf(readHistory(ws, info.id), revisionOf(ws, info.id))}).`);
  },

  async serve() {
    const running = await findServer();
    if (running && running.version === VERSION) return console.log(`Collection: ${running.url}`);
    // Started by another version of the skill: replace it.
    if (running) await stopServer(running.pid);
    for (const runner of allRunners()) runner.prepare(ws);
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
    const running = await findServer();
    if (!running) return console.log("Not running.");
    await stopServer(running.pid);
    console.log("Stopped.");
  },

  reviews() {
    const ids = args[0] ? [assertId(args[0])] : listPrototypeIds(ws);
    const found = ids
      .map((id) => ({ info: readPrototype(ws, id), history: readHistory(ws, id) }))
      .filter(({ info, history }) => args[0] || statusOf(history, revisionOf(ws, info.id)) === "changes");
    if (!found.length) return console.log("Nothing needs changes.");
    for (const { info, history } of found) {
      const title = new Map(info.pages.map((page) => [page.id, page.title]));
      console.log(`${info.id} (${info.name}): ${statusOf(history, revisionOf(ws, info.id))}`);
      history.forEach((entry, index) => {
        const latest = index === history.length - 1 ? "  <- answer this" : "";
        if (entry.type === "revision") return console.log(`  ${entry.at}  revised: ${entry.note}`);
        console.log(`  ${entry.at}  ${entry.verdict === "changes" ? `needs changes${latest}` : "approved"}`);
        for (const comment of entry.comments) console.log(`    - ${comment.page ? `page ${comment.page} (${title.get(comment.page) ?? "removed page"})` : "whole flow"}: ${comment.text.replace(/\n/g, "\n      ")}`);
      });
      console.log("");
    }
    console.log("Comments are the user's requests about the prototype. Revise, run check, then resubmit with a note.");
  },

  resubmit() {
    const id = requireArg(args[0], "prototype id");
    resubmit(ws, id, values.note ?? "");
    console.log(`"${id}" is waiting for the user's review again.`);
  },
};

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
