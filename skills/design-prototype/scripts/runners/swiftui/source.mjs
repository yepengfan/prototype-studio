// Reading Swift as text, for the few things the compiler does not report.
import fs from "node:fs";
import path from "node:path";

/** Blank out comments and string contents, keeping every line and column. */
export function codeOnly(/** @type {string} */ text) {
  return text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"/g, (part) => part.replace(/[^\n"]/g, " "));
}

export const lineAt = (/** @type {string} */ text, /** @type {number} */ index) => text.slice(0, index).split("\n").length;

/** The declaration that starts on a line, up to its closing brace. */
export function bodyFrom(/** @type {string} */ text, /** @type {number} */ line) {
  const code = codeOnly(text);
  const start = code.split("\n").slice(0, line).join("\n").length;
  let depth = 0;
  for (let i = code.indexOf("{", start); i >= 0 && i < code.length; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}" && --depth === 0) return code.slice(start, i + 1);
  }
  return code.slice(start);
}

const SKIP = /^(\.|node_modules$|build$|DerivedData$|Pods$|Carthage$|Tests$|.*Tests$|.*\.(xcodeproj|xcworkspace|xcassets|playground)$)/;

/** Swift files and packages of a project, without dependencies, tests and build output. */
export function swiftFiles(/** @type {string} */ root) {
  /** @type {string[]} */
  const files = [];
  const visit = (/** @type {string} */ dir, /** @type {number} */ depth) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.test(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && depth < 12) visit(full, depth + 1);
      else if (entry.isFile() && entry.name.endsWith(".swift")) files.push(full);
    }
  };
  visit(root, 0);
  return files.sort();
}

/** Names of the views a file declares, by reading its text. */
export const viewsIn = (/** @type {string} */ file) => [...codeOnly(fs.readFileSync(file, "utf8")).matchAll(/\bstruct (\w+)(?:<[^>]*>)?\s*:\s*[^{]*\bView\b/g)].map(([, name]) => name).filter((name) => !/_Previews$/.test(name));
