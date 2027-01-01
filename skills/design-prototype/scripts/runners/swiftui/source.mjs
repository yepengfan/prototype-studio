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

/**
 * What a view is made with: its own initialiser, or its stored properties as Swift turns them into one.
 * Null when the file does not declare it. Written as elsewhere: `events: [Event]`, `onOpen?: (Event) -> Void` for one with a default.
 */
export function parametersIn(/** @type {string} */ text, /** @type {string} */ name) {
  const code = codeOnly(text);
  const start = new RegExp(`\\bstruct\\s+${name}\\b`).exec(code);
  if (!start) return null;
  const body = bodyFrom(text, lineAt(code, start.index) - 1).replace(/^[^{]*\{/, "");
  // Only what stands directly in the struct, not in its functions or computed properties.
  let depth = 0;
  const own = [...body].map((c) => {
    if (c === "}") depth--;
    const shown = depth === 0 ? c : c === "\n" ? c : " ";
    if (c === "{") depth++;
    return shown;
  }).join("");
  const init = /(?<![\w.])init\s*\(/.exec(own);
  const parts = init ? splitTop(inBrackets(own, init.index + init[0].length - 1)).map((p) => p.replace(/^\s*(\w+)(?:\s+\w+)?\s*:/, "$1:"))
    : own.split(/[\n;]/).flatMap((line) => {
        const [, before, kind, rest] = /^\s*(.*?)\b(let|var)\s+(\w+\s*(?::.*|=.*))$/.exec(line) ?? [];
        // Private ones and what SwiftUI supplies are not given by the caller. A "let" with a value cannot be changed.
        if (!rest || /\b(private|fileprivate|static|lazy)\b|@(State|StateObject|Environment|EnvironmentObject|AppStorage|SceneStorage|FocusState|GestureState|Namespace|ScaledMetric|Query)\b/.test(before)) return [];
        if (kind === "let" && /(?<![=<>!])=(?!=)/.test(rest)) return [];
        // A computed property: a type, and then a brace without a value.
        if (/\{\s*\}?\s*$/.test(rest) && !/=/.test(rest)) return [];
        return [/@Binding\b/.test(before) ? rest.replace(/:\s*([^=]+)/, ": Binding<$1>") : rest];
      });
  return parts.map((part) => part.trim()).filter(Boolean).map((part) => {
    const [, label, type = "", value] = /** @type {(string | undefined)[]} */ (/^(\w+)\s*(?::\s*(.*?))?\s*((?<![=<>!-])=(?![=>]).*)?$/s.exec(part) ?? [undefined, part, undefined, undefined]);
    return `${label}${value || /\?$/.test(type) ? "?" : ""}: ${type.replace(/@\w+\s+/g, "").replace(/\s+/g, " ").replace(/\s+>/g, ">").trim() || "..."}`;
  });
}

/** What stands between a bracket and the one that closes it. */
function inBrackets(/** @type {string} */ text, /** @type {number} */ open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if ("([{<".includes(text[i])) depth++;
    else if (")]}".includes(text[i]) || (text[i] === ">" && text[i - 1] !== "-")) depth--;
    if (!depth) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

/** Split at the commas that are not inside brackets. */
function splitTop(/** @type {string} */ text) {
  const parts = [""];
  let depth = 0;
  for (const [i, c] of [...text].entries()) {
    if ("([{<".includes(c)) depth++;
    else if (")]}".includes(c) || (c === ">" && text[i - 1] !== "-")) depth--;
    if (c === "," && !depth) parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts;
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
