// The workspace's own npm folder: build tools and public design systems.
// Nothing is ever installed into the host project.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { TEMPLATE_DIR, UserError, listFiles, writeJson } from "../../lib/workspace.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").System} System
 */

const TEMPLATE = path.join(TEMPLATE_DIR, "workspace");

export function run(/** @type {string} */ command, /** @type {string[]} */ args, /** @type {string} */ cwd) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", shell: process.platform === "win32", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "1" } });
  if (result.status !== 0)
    throw new UserError(`"${command} ${args.join(" ")}" failed:\n${result.error?.message ?? `${result.stdout}\n${result.stderr}`.trim().slice(-3000)}`);
}

export const npmInstall = (/** @type {Workspace} */ ws, /** @type {string[]} */ packages = []) =>
  run("npm", ["install", "--save-exact", "--ignore-scripts", "--no-audit", "--no-fund", ...packages], ws.dir);

/** Create the workspace, refresh the runtime files and install dependencies if needed. */
export function prepare(/** @type {Workspace} */ ws) {
  fs.mkdirSync(ws.dir, { recursive: true });
  const ignore = path.join(ws.dir, ".gitignore");
  if (!fs.existsSync(ignore)) fs.copyFileSync(path.join(TEMPLATE, "gitignore"), ignore);

  for (const source of listFiles(path.join(TEMPLATE, "runtime"))) {
    const target = path.join(ws.dir, "runtime", path.basename(source));
    const text = fs.readFileSync(source, "utf8");
    if (fs.existsSync(target) && fs.readFileSync(target, "utf8") === text) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }

  const manifest = path.join(ws.dir, "package.json");
  const template = JSON.parse(fs.readFileSync(path.join(TEMPLATE, "package.json"), "utf8"));
  const current = fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, "utf8")) : template;
  const merged = { ...current, dependencies: { ...current.dependencies, ...template.dependencies } };
  if (!fs.existsSync(manifest) || JSON.stringify(merged) !== JSON.stringify(current)) writeJson(manifest, merged);

  const installed = path.join(ws.dir, "node_modules", ".package-lock.json");
  if (!fs.existsSync(installed) || fs.statSync(installed).mtimeMs < fs.statSync(manifest).mtimeMs) {
    console.error("Installing prototype tooling into .prototypes/node_modules (first run only) ...");
    npmInstall(ws);
    const now = new Date();
    if (fs.existsSync(installed)) fs.utimesSync(installed, now, now);
  }
}

/** @returns {Promise<{ vite: typeof import("vite"), react: any, tailwind: any, typescript: typeof import("typescript"), chromium: import("playwright-core").BrowserType }>} */
export const loadTools = (/** @type {Workspace} */ ws) => import(pathToFileURL(path.join(ws.dir, "runtime", "tools.mjs")).href);

/** Folder of a package as seen from `from`, or null. */
export function packageDir(/** @type {string} */ from, /** @type {string} */ name) {
  for (const base of createRequire(path.join(from, "noop.js")).resolve.paths(name) ?? []) {
    const dir = path.join(base, name);
    if (fs.existsSync(path.join(dir, "package.json"))) return fs.realpathSync(dir);
  }
  return null;
}

/**
 * One copy of React for the whole preview. Project components must run on the
 * project's React; two copies would break hooks.
 */
export function reactDirs(/** @type {Workspace} */ ws, /** @type {System} */ system) {
  const from = system.kind === "project" ? ws.project : ws.dir;
  const react = packageDir(from, "react");
  // A React Native project may not have react-dom; the workspace copy matches React 19.
  const reactDom = packageDir(from, "react-dom") ?? packageDir(ws.dir, "react-dom");
  if (!react || !reactDom) throw new UserError(`React is not installed in ${from}. Install the project's dependencies first.`);
  return {
    react,
    reactDom,
    types: packageDir(from, "@types/react") ?? packageDir(ws.dir, "@types/react"),
    domTypes: packageDir(from, "@types/react-dom") ?? packageDir(ws.dir, "@types/react-dom"),
  };
}
