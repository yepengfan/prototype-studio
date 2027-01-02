// Finds and sets up design systems. A system is a folder with a `system.json`
// that says where the real components are and how to load their styles.
import fs from "node:fs";
import path from "node:path";
import { UserError, folderName, isInside, listFiles, listSystems, readSystem, systemDir, toPosix, writeJson } from "../../lib/workspace.mjs";
import { tailwindVersion } from "./build.mjs";
import { npmInstall, packageDir, prepare, run } from "./tooling.mjs";
import { hostTsconfig } from "./resolve.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").System} System
 */

const SHADCN_CLI = "shadcn@4.24.1";
const REACT_NATIVE = ["react-native@0.89.1", "react-native-web@0.22.0", "react-native-safe-area-context@5.11.1"];
const PAPER = ["react-native-paper@5.15.5", "@react-native-vector-icons/material-design-icons@14.0.2", "@fontsource/roboto@6.0.1"];
const LIBRARIES = {
  web: ["@mui/material", "antd", "@chakra-ui/react", "@mantine/core", "@fluentui/react-components", "@radix-ui/themes", "@heroui/react", "react-bootstrap"],
  mobile: ["react-native-paper", "@rneui/themed", "tamagui"],
};
const ICONS = ["lucide-react", "react-icons", "@heroicons/react", "@tabler/icons-react", "@phosphor-icons/react", "@radix-ui/react-icons", "@mui/icons-material", "@ant-design/icons"];
const PASS_THROUGH = `import type { ReactNode } from "react";

// Wraps every page. Add the design system's own provider or theme here.
export function Provider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
`;

/** As its package.json says, without the scope of an organisation. */
function projectName(/** @type {Workspace} */ ws) {
  const file = path.join(ws.project, "package.json");
  const name = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).name : undefined;
  return (typeof name === "string" && name.split("/").at(-1)) || folderName(ws);
}

function hostDependencies(/** @type {Workspace} */ ws) {
  const file = path.join(ws.project, "package.json");
  if (!fs.existsSync(file)) return {};
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  return { ...manifest.peerDependencies, ...manifest.devDependencies, ...manifest.dependencies };
}

/** Folders named like a component library, with the number of component files in each. */
function componentFolders(/** @type {Workspace} */ ws) {
  /** @type {{ dir: string, count: number }[]} */
  const found = [];
  const visit = (/** @type {string} */ dir, /** @type {number} */ depth) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || /^(\.|node_modules$|dist$|build$|coverage$|out$)/.test(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (/^(components|ui|design-system)$/i.test(entry.name)) {
        const count = listFiles(full).filter((file) => /\.[jt]sx$/.test(file) && !/\.(test|spec|stories)\./.test(file)).length;
        if (count) found.push({ dir: toPosix(path.relative(ws.project, full)), count });
      }
      if (depth < 5) visit(full, depth + 1);
    }
  };
  visit(ws.project, 0);
  return found.sort((a, b) => b.count - a.count);
}

/** `src/components` already covers `src/components/ui`. */
const outermost = (/** @type {{ dir: string, count: number }[]} */ folders) => folders.filter((f) => !folders.some((o) => o !== f && f.dir.startsWith(`${o.dir}/`)));

export async function discoverSystems(/** @type {Workspace} */ ws) {
  const own = listSystems(ws).filter((s) => s.platform in LIBRARIES);
  /** @type {import("../index.mjs").SystemOption[]} */
  const options = own.map((s) => ({ label: `${s.name} (already set up as "${s.id}")`, platform: s.platform, command: `create <id> --system ${s.id}` }));
  const ready = new Set(own.map((s) => s.id));
  const dependencies = hostDependencies(ws);
  const hostPlatform = "react-native" in dependencies ? "mobile" : "web";
  const folders = "react" in dependencies && !own.some((s) => s.kind === "project") ? outermost(componentFolders(ws)) : [];
  if (folders.length)
    options.push({ label: "This project's components, then a public library", platform: hostPlatform, command: `find --platform ${hostPlatform}`, note: folders.map((f) => `${f.count} component files in ${f.dir}`).join(", ") });
  for (const [platform, names] of Object.entries(LIBRARIES))
    for (const name of names)
      if (name in dependencies && name !== "react-native-paper")
        options.push({ label: name, platform, command: `add-system npm --platform ${platform} --package ${name}`, note: "already used by this project" });
  if (!ready.has("shadcn")) options.push({ label: "shadcn/ui", platform: "web", command: "add-system shadcn", note: "public library" });
  if (!ready.has("paper"))
    options.push({ label: "React Native Paper (Material Design 3)", platform: "mobile", command: "add-system paper", note: "react-native-paper" in dependencies ? "already used by this project" : "public library" });
  // Recommend what the project already uses, one per platform; the first match wins.
  for (const platform of ["web", "mobile"]) {
    const candidates = options.filter((option) => option.platform === platform);
    const pick = candidates.find((o) => o.label.startsWith("This project")) ?? candidates.find((o) => o.note?.startsWith("already used")) ?? candidates[0];
    if (pick) pick.recommended = true;
  }
  return options;
}

/** @returns {Promise<string>} the id of the new system */
export async function addSystem(/** @type {Workspace} */ ws, /** @type {string} */ kind, /** @type {Record<string, any>} */ options) {
  const add = { shadcn: addShadcn, paper: addPaper, project: addProject, npm: addPackage }[kind];
  if (!add) throw new UserError(`Unknown design system "${kind}". Use shadcn, paper, project or npm; run "systems" to see what fits.`);
  const id = options.id ?? (kind === "npm" ? packageId(options.package) : kind);
  if (fs.existsSync(path.join(systemDir(ws, id), "system.json")) && !options.refresh) return id;
  const fixed = { shadcn: "web", paper: "mobile" }[kind];
  if (fixed && options.platform && options.platform !== fixed)
    throw new UserError(`${kind} is a ${fixed} design system; it does not fit platform "${options.platform}". Tell the user and let them choose again.`);
  prepare(ws);
  add(ws, id, options);
  return id;
}

const packageId = (/** @type {string | undefined} */ name) => {
  if (!name) throw new UserError("Name the package: add-system npm --platform web --package <name>");
  return name.replace(/^@/, "").replace(/(?<=.)@.*$/, "").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
};

function save(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {Partial<System>} */ system, /** @type {Record<string, string>} */ files = {}) {
  const dir = systemDir(ws, id);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries({ "setup.tsx": PASS_THROUGH, ...files })) fs.writeFileSync(path.join(dir, name), text);
  // Written last: its presence marks a finished setup.
  writeJson(path.join(dir, "system.json"), { ...system, setup: "setup.tsx" });
}

/** The official CLI, pointed at the workspace instead of the host project. */
function addShadcn(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  const dir = systemDir(ws, id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  // The CLI only runs inside something it recognises as a Vite app.
  const scaffold = {
    "vite.config.js": "export default {};\n",
    "index.html": '<div id="root"></div>\n',
    "tsconfig.json": JSON.stringify({ compilerOptions: { jsx: "react-jsx", module: "esnext", moduleResolution: "bundler", paths: { "@/*": [`./systems/${id}/*`] } } }),
  };
  fs.writeFileSync(path.join(dir, "theme.css"), '@import "tailwindcss";\n');
  try {
    for (const [name, text] of Object.entries(scaffold)) fs.writeFileSync(path.join(ws.dir, name), text);
    run("npx", ["-y", SHADCN_CLI, "init", "-y", "-b", "base", "-p", "nova", "--css-variables"], ws.dir);
    run("npx", ["-y", SHADCN_CLI, "add", "--all", "-y", "-s"], ws.dir);
    fs.renameSync(path.join(ws.dir, "components.json"), path.join(dir, "components.json"));
  } finally {
    for (const name of [...Object.keys(scaffold), "components.json"]) fs.rmSync(path.join(ws.dir, name), { force: true });
  }
  save(
    ws,
    id,
    {
      name: "shadcn/ui",
      platform: "web",
      kind: "public",
      sources: [{ dir: "components/ui" }],
      // The calendar and chart are meant to be combined with these.
      allow: ["lucide-react", "cn", "date-fns", "react-day-picker/locale", "recharts", "@/lib/*", "@/hooks/*"],
      paths: { "@/*": ["./*"] },
      styles: ["theme.css"],
    },
    {
      "setup.tsx": `import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";

// Wraps every page, so tooltips and toasts work across the whole flow.
export function Provider({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider>
      <Toaster>{children}</Toaster>
    </TooltipProvider>
  );
}
`,
    },
  );
}

function addPaper(/** @type {Workspace} */ ws, /** @type {string} */ id) {
  npmInstall(ws, [...REACT_NATIVE, ...PAPER]);
  save(
    ws,
    id,
    { name: "React Native Paper", platform: "mobile", kind: "public", sources: [{ package: "react-native-paper" }], allow: [], paths: {}, styles: ["fonts.css"] },
    {
      "fonts.css": `@import "@fontsource/roboto/400.css";
@import "@fontsource/roboto/500.css";
@font-face {
  font-family: "MaterialDesignIcons";
  src: url("@react-native-vector-icons/material-design-icons/fonts/MaterialDesignIcons.ttf");
}
`,
      "setup.tsx": `import type { ReactNode } from "react";
import { MD3LightTheme, PaperProvider } from "react-native-paper";

// Wraps every page. Change the theme here to match a brand.
export function Provider({ children }: { children: ReactNode }) {
  return <PaperProvider theme={MD3LightTheme}>{children}</PaperProvider>;
}
`,
    },
  );
}

/** Any other npm library that ships type declarations. */
function addPackage(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {Record<string, any>} */ options) {
  if (options.platform !== "web" && options.platform !== "mobile") throw new UserError("Say which platform the package is for: --platform web or --platform mobile");
  npmInstall(ws, [options.package, ...(options.with ?? []), ...(options.platform === "mobile" ? REACT_NATIVE : [])]);
  const name = options.package.replace(/(?<=.)@.*$/, "");
  const allow = (options.with ?? []).map((/** @type {string} */ p) => p.replace(/(?<=.)@.*$/, "")).filter((/** @type {string} */ p) => ICONS.includes(p));
  save(ws, id, { name, platform: options.platform, kind: "public", sources: [{ package: name }], allow, paths: {}, styles: [] });
}

/** Components that already live in the host project. They are read in place, never copied. */
function addProject(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {Record<string, any>} */ options) {
  if (options.platform !== "web" && options.platform !== "mobile") throw new UserError("Say which platform the components are for: --platform web or --platform mobile");
  const known = fs.existsSync(path.join(systemDir(ws, id), "system.json")) ? readSystem(ws, id) : null;
  const named = options.dir ?? outermost(componentFolders(ws)).map((f) => f.dir);
  if (!named.length) throw new UserError(`No folder named components, ui or design-system with components in it. Name the folder of reusable components: find --platform ${options.platform} --dir <folder> [--dir ...]`);
  const dirs = named.map((/** @type {string} */ dir) => {
    const full = path.resolve(ws.project, dir);
    if (!isInside(ws.project, full) || !fs.existsSync(full)) throw new UserError(`No such folder in this project: ${dir}`);
    return full;
  });
  if (!packageDir(ws.project, "react")) throw new UserError("The project's dependencies are not installed. Install them first, so its components can run.");
  if (options.platform === "mobile") npmInstall(ws, [...REACT_NATIVE.slice(1)]);

  const here = systemDir(ws, id);
  const relative = (/** @type {string} */ file) => toPosix(path.relative(here, file));
  const sources = dirs.map((/** @type {string} */ dir) => ({ dir: relative(dir) }));
  // Someone may have edited the rest by hand.
  if (known) return writeJson(path.join(here, "system.json"), { ...known, sources, discovered: options.dir ? undefined : true });
  const { file: tsconfig, paths } = hostTsconfig(ws.project);
  const covered = dirs.every((/** @type {string} */ dir) => Object.values(paths).flat().some((target) => isInside(target.replace(/\*.*$/, ""), dir)));
  const styles = options.style?.length ? options.style.map((/** @type {string} */ s) => path.resolve(ws.project, s)) : globalStyles(ws.project);
  for (const style of styles) if (!fs.existsSync(style)) throw new UserError(`No such stylesheet: ${style}`);
  save(ws, id, {
    name: options.name ?? `${projectName(ws)} components`,
    platform: options.platform,
    kind: "project",
    sources,
    confirm: true,
    ...(options.dir ? {} : { discovered: true }),
    allow: Object.keys(hostDependencies(ws)).filter((name) => ICONS.includes(name)),
    paths: covered ? {} : { "@host/*": [relative(path.join(ws.project, "*"))] },
    ...(tsconfig ? { tsconfig: relative(tsconfig) } : {}),
    styles: styles.map(relative),
  });
}

/** Let a public system fill the gaps of the project's own. */
export async function setLibrary(/** @type {Workspace} */ ws, /** @type {string} */ id, /** @type {string} */ libraryId) {
  const [system, library] = [readSystem(ws, id), readSystem(ws, libraryId)];
  if (library.kind !== "public" || library.platform !== system.platform) throw new UserError(`"${libraryId}" cannot fill the gaps of "${id}": it must be a public library for ${system.platform}.`);
  if (tailwindVersion(ws, system) === 3 && tailwindVersion(ws, library) === 4) throw new UserError(`${library.name} needs Tailwind 4 and this project uses Tailwind 3, so they cannot share a page. List what is missing in prototype.json instead, or pick a library without Tailwind.`);
  writeJson(path.join(systemDir(ws, id), "system.json"), { ...system, library: libraryId });
}

/** The stylesheet the app loads globally: tokens, resets and fonts. */
function globalStyles(/** @type {string} */ project) {
  const names = ["src/index.css", "src/styles.css", "src/globals.css", "src/app/globals.css", "app/globals.css", "src/styles/globals.css", "src/styles/index.css", "styles/globals.css", "src/App.css"];
  const file = names.map((name) => path.join(project, name)).find((candidate) => fs.existsSync(candidate));
  return file ? [file] : [];
}
