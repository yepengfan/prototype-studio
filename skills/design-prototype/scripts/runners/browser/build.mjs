// Builds a prototype into static files. A static bundle per prototype keeps
// design systems apart and leaves no dev servers running.
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { componentPlace } from "../../lib/components.mjs";
import { UserError, listFiles, prototypeDir, readSystem, revisionOf, systemDir, toPosix } from "../../lib/workspace.mjs";
import { sourcesOf } from "./inventory.mjs";
import { aliasesFor, libraryOf, matchPattern, stylesOf } from "./resolve.mjs";
import { loadTools, packageDir, prepare, reactDirs } from "./tooling.mjs";

/**
 * @typedef {import("../../lib/workspace.mjs").Workspace} Workspace
 * @typedef {import("../../lib/workspace.mjs").Prototype} Prototype
 * @typedef {import("../../lib/workspace.mjs").System} System
 */

/** Everything that affects the bundle: the prototype, its system and the runtime. */
function buildKey(/** @type {Workspace} */ ws, /** @type {Prototype} */ info, /** @type {System} */ system) {
  const hash = createHash("sha256").update(revisionOf(ws, info.id));
  const styles = stylesOf(ws, system);
  const files = [systemDir(ws, system.id), ...(system.library ? [systemDir(ws, system.library)] : []), path.join(ws.dir, "runtime"), ...sourcesOf(ws, system).dirs].flatMap(listFiles);
  for (const file of new Set([...files, ...styles, path.join(ws.dir, "package.json")])) hash.update(file).update(fs.readFileSync(file));
  return hash.digest("hex");
}

/** @type {Map<string, Promise<string>>} */
const running = new Map();

/** Build unless an up to date bundle exists. Parallel requests share one build. */
export function build(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  const key = `${ws.dir}:${info.id}`;
  const current = running.get(key) ?? buildOnce(ws, info).finally(() => running.delete(key));
  running.set(key, current);
  return current;
}

async function buildOnce(/** @type {Workspace} */ ws, /** @type {Prototype} */ info) {
  const system = readSystem(ws, info.system);
  prepare(ws);
  const outDir = path.join(ws.cache, info.id, "dist");
  const stamp = path.join(ws.cache, info.id, "build-key");
  const key = buildKey(ws, info, system);
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === key && fs.existsSync(path.join(outDir, "index.html"))) return outDir;

  const { vite, react, tailwind } = await loadTools(ws);
  const root = writeEntry(ws, info, system);
  const dirs = reactDirs(ws, system);
  const css = tailwindSetup(ws, info, system);
  const mobile = system.platform === "mobile";
  fs.rmSync(stamp, { force: true });
  try {
    await vite.build({
      root,
      configFile: false,
      envFile: false,
      logLevel: "silent",
      base: "./",
      publicDir: false,
      plugins: [systemAliases(ws, system), react(), ...(css.version === 4 ? [tailwind()] : [])],
      css: { postcss: css.postcss },
      resolve: {
        alias: [
          { find: /^react(?=$|\/)/, replacement: dirs.react },
          { find: /^react-dom(?=$|\/)/, replacement: dirs.reactDom },
          ...(mobile ? [{ find: /^react-native$/, replacement: "react-native-web" }] : []),
        ],
        // React Native packages ship `.web` variants next to native files.
        ...(mobile ? { extensions: [".web.tsx", ".web.ts", ".web.jsx", ".web.js", ".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"] } : {}),
      },
      define: { "process.env.NODE_ENV": '"production"', ...(mobile ? { __DEV__: "false", global: "globalThis", "process.env.EXPO_OS": '"web"' } : {}) },
      build: { outDir, emptyOutDir: true, minify: false, chunkSizeWarningLimit: Infinity },
    });
  } catch (error) {
    throw new UserError(`Build failed: ${/** @type {Error} */ (error).message}`);
  }
  fs.writeFileSync(stamp, key);
  return outDir;
}

/** Host aliases such as `@/components`, resolved by Vite so CSS and images work too. */
function systemAliases(/** @type {Workspace} */ ws, /** @type {System} */ system) {
  return {
    name: "prototype-system-aliases",
    enforce: /** @type {const} */ ("pre"),
    /** @this {any} */
    async resolveId(/** @type {string} */ source, /** @type {string | undefined} */ importer) {
      for (const [pattern, targets] of Object.entries(aliasesFor(ws, system, importer?.split("?")[0] ?? ""))) {
        const rest = matchPattern(pattern, source);
        if (rest === null) continue;
        for (const target of targets) {
          const found = await this.resolve(target.replace("*", rest), importer, { skipSelf: true });
          if (found) return found;
        }
      }
      return null;
    },
  };
}

function writeEntry(/** @type {Workspace} */ ws, /** @type {Prototype} */ info, /** @type {System} */ system) {
  const root = path.join(ws.cache, info.id, "entry");
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  const dir = systemDir(ws, system.id);
  const from = (/** @type {string} */ file) => JSON.stringify(toPosix(path.relative(root, file)));
  const flow = ["flow.tsx", "flow.jsx"].map((name) => path.join(prototypeDir(ws, info.id), name)).find((file) => fs.existsSync(file));
  if (!flow) throw new UserError(`.prototypes/${info.id}/flow.tsx is missing.`);

  const css = stylesOf(ws, system).map((style) => `@import ${from(style)};`);
  if (tailwindVersion(ws, system) === 4)
    // Name the folders: Tailwind does not look into dot folders or outside the root by itself.
    css.push(...[prototypeDir(ws, info.id), dir, ...(system.library ? [systemDir(ws, system.library)] : []), ...sourcesOf(ws, system).dirs].map((source) => `@source ${from(source)};`));
  const setups = [system, libraryOf(ws, system)].flatMap((s) => (s?.setup ? [path.resolve(systemDir(ws, s.id), s.setup)] : []));
  const components = (info.components ?? []).map(({ name }) => ({ name, ...componentPlace(ws, info, name) }));
  for (const { name, main, samples } of components) if (!main || !samples) throw new UserError(`The new component "${name}" is not complete. Run: check ${info.id}`);
  fs.writeFileSync(path.join(root, "styles.css"), `${css.join("\n")}\n`);
  fs.writeFileSync(
    path.join(root, "main.js"),
    [
      `import "./styles.css";`,
      ...setups.map((setup, i) => `import { Provider as P${i} } from ${from(setup)};`),
      `import { mount } from "@prototype/runtime";`,
      `import flow from ${from(flow)};`,
      ...components.flatMap(({ name, main, samples }, i) => [`import { ${name} as C${i} } from ${from(main ?? "")};`, `import S${i} from ${from(samples ?? "")};`]),
      `mount(flow, [${setups.map((_, i) => `P${i}`).join(", ")}], [${components.map(({ name }, i) => `{ name: "${name}", component: C${i}, samples: S${i} }`).join(", ")}]);`,
    ].join("\n"),
  );
  // React Native lays out with flex, so its root must fill the viewport.
  const layout = system.platform === "mobile" ? "html,body{height:100%;margin:0;overflow:hidden}#root{display:flex;height:100%}" : "";
  fs.writeFileSync(
    path.join(root, "index.html"),
    `<!doctype html>
<html lang="und">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="icon" href="data:," />
    <title>${info.name.replace(/[&<]/g, (c) => (c === "&" ? "&amp;" : "&lt;"))}</title>
    <style>${layout}</style>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.js"></script>
  </body>
</html>
`,
  );
  return root;
}

export function tailwindVersion(/** @type {Workspace} */ ws, /** @type {System} */ system) {
  const text = stylesOf(ws, system).map((style) => fs.readFileSync(style, "utf8")).join("\n");
  if (/@import\s+["']tailwindcss/.test(text)) return 4;
  return /@tailwind\s+(base|utilities)/.test(text) ? 3 : null;
}

/** Tailwind 4 uses our plugin; Tailwind 3 and other PostCSS setups use the host's own. */
function tailwindSetup(/** @type {Workspace} */ ws, /** @type {Prototype} */ info, /** @type {System} */ system) {
  const version = tailwindVersion(ws, system);
  if (version === 4) return { version, postcss: { plugins: [] } };
  if (version === null) return { version, postcss: system.kind === "project" ? ws.project : { plugins: [] } };
  const host = createRequire(path.join(ws.project, "package.json"));
  const config = ["js", "cjs", "mjs", "ts"].map((ext) => path.join(ws.project, `tailwind.config.${ext}`)).find((file) => fs.existsSync(file));
  if (!packageDir(ws.project, "tailwindcss") || !config) throw new UserError("The project's stylesheet needs Tailwind 3, but its package or tailwind.config file was not found.");
  const settings = host("tailwindcss/loadConfig")(config);
  const content = [prototypeDir(ws, info.id), ...sourcesOf(ws, system).dirs].map((dir) => `${toPosix(dir)}/**/*.{js,jsx,ts,tsx}`);
  return { version, postcss: { plugins: [host("tailwindcss")({ ...settings, content })] } };
}
