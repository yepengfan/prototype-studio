// The design systems a SwiftUI prototype can use: Apple's components alone, or
// the project's own first and Apple's for the rest.
import fs from "node:fs";
import path from "node:path";
import { TEMPLATE_DIR, UserError, isInside, listFiles, listSystems, prepareWorkspace, prototypeDir, readSystem, systemDir, toPosix, writeJson } from "../../lib/workspace.mjs";
import { changesSince, chosenNames, notChosen, onlyToLook, readChoice, unconfirmed } from "../../lib/choices.mjs";
import { describeOwn, findInPackages, packageDirs, readPackage } from "./packages.mjs";
import { componentsUse } from "./build.mjs";
import { isMac } from "./platforms.mjs";
import { appleSdk, describeApple, describeAppleList } from "./sdk.mjs";
import { requireXcode, unavailable } from "./tools.mjs";

/** @typedef {import("../../lib/workspace.mjs").Workspace} Workspace */

export const TEMPLATE = path.join(TEMPLATE_DIR, "swiftui");
/** iPhone had the short names first, and keeps them. */
const APPLE = (/** @type {string} */ platform) => (isMac(platform) ? "apple-mac" : "apple");

export async function discoverSystems(/** @type {Workspace} */ ws, /** @type {string} */ platform) {
  const ready = listSystems(ws).filter((s) => s.platform === platform);
  const why = unavailable(platform);
  /** @type {import("../index.mjs").SystemOption[]} */
  const options = ready.map((s) => ({ label: `${s.name} (already set up as "${s.id}")`, platform, command: `create <id> --platform ${platform} --system ${s.id}` }));
  // Without Xcode there is nothing to choose; say it once, and only when it could matter.
  if (why) return ready.length || packageDirs(ws).length ? [{ label: `SwiftUI${isMac(platform) ? " for the Mac" : ""} is not available`, platform, command: why }] : [];
  if (!ready.some((s) => s.kind === "project")) {
    const packages = await Promise.all(packageDirs(ws).map(readPackage));
    const usable = packages.filter((p) => !p.problem);
    if (usable.length) options.push({ label: `This project's components, then Apple's`, platform, command: `find --platform ${platform}`, note: `Swift package ${usable.map((p) => p.name).join(", ")}` });
  }
  if (!ready.some((s) => s.kind === "public")) options.push({ label: "Apple's SwiftUI components", platform, command: `add-system apple${isMac(platform) ? ` --platform ${platform}` : ""}`, note: "from the installed Xcode" });
  const pick = options.find((o) => o.label.startsWith("This project")) ?? options[0];
  if (pick) pick.recommended = true;
  return options;
}

/** @returns {Promise<string>} the id of the new system */
export async function addSystem(/** @type {Workspace} */ ws, /** @type {string} */ platform, /** @type {string} */ kind, /** @type {Record<string, any>} */ options) {
  if (kind !== "apple" && kind !== "project") throw new UserError(`Unknown design system "${kind}" for SwiftUI. Use apple or project.`);
  requireXcode(platform);
  const id = options.id ?? (kind === "apple" ? APPLE(platform) : kind);
  const dir = systemDir(ws, id);
  const file = path.join(dir, "system.json");
  if (fs.existsSync(file) && !options.refresh) return id;
  /** @type {Partial<import("../../lib/workspace.mjs").System>} */
  let system = { name: "SwiftUI", platform, kind: "public", sources: [], setup: "Setup.swift" };
  if (kind === "project") {
    const dirs = options.dir?.length ? options.dir.map((/** @type {string} */ d) => folder(ws, d)) : packageDirs(ws);
    if (!dirs.length) throw new UserError(`No Swift package in ${ws.project}. Only public components of a local Swift package can be used; those in an app target cannot. Use Apple's components instead: add-system apple${isMac(platform) ? ` --platform ${platform}` : ""}`);
    system = { ...system, name: await nameOf(dirs), kind: "project", sources: dirs.map((/** @type {string} */ d) => ({ dir: toPosix(path.relative(dir, d)) })), confirm: true };
    if (options.refresh && fs.existsSync(file)) {
      const { discovered: _discovered, ...old } = readSystem(ws, id);
      system = { ...old, sources: system.sources };
    }
    // Folders the user named stay as they are; the others are looked up again.
    if (!options.dir?.length) system.discovered = true;
  }
  prepareWorkspace(ws);
  fs.mkdirSync(dir, { recursive: true });
  const setup = path.join(dir, "Setup.swift");
  if (!fs.existsSync(setup)) fs.copyFileSync(path.join(TEMPLATE, "system", "Setup.swift"), setup);
  // Written last: its presence marks a finished setup.
  writeJson(file, system);
  return id;
}

/** After the packages and not after the folder, which has another name in every worktree. */
async function nameOf(/** @type {string[]} */ dirs) {
  const packages = await Promise.all(dirs.map((dir) => readPackage(fs.realpathSync(dir))));
  const names = [...new Set((packages.some((p) => p.products.length) ? packages.filter((p) => p.products.length) : packages).map((p) => p.name))].sort();
  return names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more packages` : `${names.join(", ").replace(/, ([^,]+)$/, " and $1")} components`;
}

function folder(/** @type {Workspace} */ ws, /** @type {string} */ dir) {
  const full = path.resolve(ws.project, dir);
  if (!isInside(ws.project, full) || !fs.existsSync(path.join(full, "Package.swift"))) throw new UserError(`No Swift package in this project at ${dir}. Name the folder that holds Package.swift.`);
  return fs.realpathSync(full);
}

export async function findComponents(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  const system = readSystem(ws, id);
  requireXcode(system.platform);
  const { components, notes } = await findInPackages(ws, system);
  return { components, notes, left: componentsUse(ws, system) };
}

export async function describeComponents(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {string[]} */ names, all = false) {
  const system = readSystem(ws, id);
  requireXcode(system.platform);
  const sdk = await appleSdk(system.platform);
  const own = system.kind === "project" ? await findInPackages(ws, system) : null;
  const open = Boolean(own && unconfirmed(ws, system));
  // Before the choice, everything that could be used is there to be looked at.
  const chosen = own && !open ? chosenNames(ws, system) : null;

  if (names.length) {
    const shown = names
      .map((name) => {
        const component = own?.components.find((c) => c.name === name);
        if (component?.impossible) return `${name}: the project has it, but it cannot be used: ${component.problem}.`;
        if (!component && own?.widgets.some((w) => w.name === name)) return `${name}: a widget. The system draws it outside the app, so no page can hold one. Use the view inside it, if the project offers that.`;
        return (component && chosen && !chosen.has(name) ? `${notChosen(id, name)}\n` : "") + ((component && own?.inventory && describeOwn(own.inventory, component)) ?? describeApple(sdk, name.replace(/^\./, ""), all) ?? `${name}: NOT IN THIS SYSTEM. Record it under "missing" if the flow needs it.`);
      })
      .join("\n\n");
    return open ? `${onlyToLook(id)}\n\n${shown}` : shown;
  }

  const usable = own?.components.filter((c) => (chosen ? chosen.has(c.name) : !c.problem)) ?? [];
  return [
    ...(own
      ? [
          open ? `${onlyToLook(id)}\n\n${system.name}, not chosen yet: ${usable.length}` : `${system.name}, chosen by the user: ${usable.length}. Use these first.`,
          ...usable.map((c) => `  ${c.name}${c.params}  (${c.from})${c.needs ? `\n      needs ${c.needs}` : ""}${c.hint ? `\n      ${c.hint}` : ""}`),
          ...(own.inventory?.helpers.length ? ["", "Public helpers in the same packages:", ...own.inventory.helpers.slice(0, 40).map((h) => `  ${h}`)] : []),
          ...(own.notes.length ? ["", ...own.notes] : []),
          changesSince(own.components, readChoice(ws, id), id),
          "",
        ]
      : []),
    describeAppleList(sdk),
    "",
    `Parameters: components ${id} <Name> [<Name> ...]     Modifiers work too: components ${id} sheet`,
  ].join("\n");
}

export async function setLibrary() {
  throw new UserError("SwiftUI prototypes always use Apple's components for what the project lacks; there is nothing to choose.");
}

export const prepare = prepareWorkspace;

/** Starter files. The agent replaces them; existing files are left alone. */
export function create(/** @type {Workspace} */ ws, /** @type {import("../index.mjs").Prototype} */ info) {
  // The Mac brings its own versions of some files, copied first.
  for (const source of [...(isMac(info.platform) ? [path.join(TEMPLATE, "prototype-mac")] : []), path.join(TEMPLATE, "prototype")])
    for (const file of listFiles(source)) {
      const target = path.join(prototypeDir(ws, info.id), path.relative(source, file));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (!fs.existsSync(target)) fs.copyFileSync(file, target);
    }
}
