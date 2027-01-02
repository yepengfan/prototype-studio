// Reading Swift as text, for the few things the compiler does not report.
import fs from "node:fs";
import path from "node:path";

/**
 * Blank out comments and string contents, keeping every line and column. Of the quotes, only those around a
 * string stay: one inside would pair with the next string when the result is read like this again.
 */
export function codeOnly(/** @type {string} */ text) {
  return text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"/g, (part) => {
    const quotes = /^(?:"""|"|)/.exec(part)?.[0] ?? "";
    return quotes + part.slice(quotes.length, part.length - quotes.length).replace(/[^\n]/g, " ") + quotes;
  });
}

export const lineAt = (/** @type {string} */ text, /** @type {number} */ index) => text.slice(0, index).split("\n").length;

/** Where the declaration that starts on a line begins and ends in the text, with its closing brace. @returns {[number, number]} */
export function rangeFrom(/** @type {string} */ text, /** @type {number} */ line) {
  const code = codeOnly(text);
  const start = code.split("\n").slice(0, line).join("\n").length;
  let depth = 0;
  for (let i = code.indexOf("{", start); i >= 0 && i < code.length; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}" && --depth === 0) return [start, i + 1];
  }
  return [start, code.length];
}

/** The declaration that starts on a line, up to its closing brace. */
export const bodyFrom = (/** @type {string} */ text, /** @type {number} */ line) => codeOnly(text).slice(...rangeFrom(text, line));

// ---- Conditions: #if, #elseif, #else ----

/** @typedef {true | false | null} Verdict  Null when it cannot be told from here. */
/** @typedef {{ os: string, arch: string, flags?: string[], canImport: (module: string) => Verdict }} Setting  What the code is built for. `flags` are names that are certainly set. */

const not = (/** @type {Verdict} */ a) => (a === null ? null : !a);
const and = (/** @type {Verdict} */ a, /** @type {Verdict} */ b) => (a === false || b === false ? false : a === null || b === null ? null : true);
const or = (/** @type {Verdict} */ a, /** @type {Verdict} */ b) => not(and(not(a), not(b)));

/** Whether a condition holds, such as `os(iOS) && !targetEnvironment(macCatalyst)`. Exported for the tests. @returns {Verdict} */
export function holds(/** @type {string} */ condition, /** @type {Setting} */ setting) {
  const tokens = condition.match(/&&|\|\||[!()]|[^\s!()&|]+(?:\s*\((?:[^()]|\([^()]*\))*\))?/g) ?? [];
  let at = 0;
  /** @returns {Verdict} */
  const single = () => {
    const token = tokens[at++];
    if (token === "!") return not(single());
    if (token === "(") {
      const value = either();
      at++;
      return value;
    }
    const [, name, inside] = /^(\w+)\s*(?:\((.*)\))?$/s.exec(token ?? "") ?? [];
    if (inside === undefined) return name === "true" ? true : name === "false" ? false : setting.flags?.includes(name) ? true : null;
    const value = inside.trim();
    if (name === "os") return value === setting.os || (value === "OSX" && setting.os === "macOS");
    if (name === "arch") return value === setting.arch;
    if (name === "targetEnvironment") return value === "simulator" ? setting.os === "iOS" : value === "macCatalyst" ? false : null;
    if (name !== "canImport") return null;
    const [module, version] = value.split(",");
    const found = setting.canImport(module.trim());
    // Which version of it is there is not looked up.
    return version && found ? null : found;
  };
  const both = () => {
    let value = single();
    while (tokens[at] === "&&") {
      at++;
      value = and(value, single());
    }
    return value;
  };
  const either = () => {
    let value = both();
    while (tokens[at] === "||") {
      at++;
      value = or(value, both());
    }
    return value;
  };
  const value = either();
  return at === tokens.length && tokens.length ? value : null;
}

/**
 * The code that counts for one platform: what other conditions keep out is blanked, and every line and
 * column stays where it was. `unsure` is what may or may not be built, with the condition it depends on.
 * @returns {{ code: string, unsure: { from: number, to: number, condition: string }[] }}
 */
export function codeFor(/** @type {string} */ text, /** @type {Setting} */ setting) {
  const lines = codeOnly(text).split("\n");
  /** @type {{ from: number, to: number, condition: string }[]} */
  const unsure = [];
  /** `earlier`: whether one of the branches before this one is taken. @type {{ outside: Verdict, earlier: Verdict, now: Verdict, condition: string, first: string }[]} */
  const open = [];
  let index = 0;
  const kept = lines.map((line) => {
    const from = index;
    index += line.length + 1;
    const [, directive, rest = ""] = /^\s*#(if|elseif|else|endif)\b(.*)$/.exec(line) ?? [];
    const blank = " ".repeat(line.length);
    if (directive === "if") {
      const outside = open.length ? open[open.length - 1].now : true;
      const value = holds(rest, setting);
      open.push({ outside, earlier: value, now: and(outside, value), condition: value === null ? `#if ${rest.trim()}` : (open.at(-1)?.condition ?? ""), first: rest.trim() });
      return blank;
    }
    const branch = open.at(-1);
    if (directive && branch) {
      if (directive === "endif") open.pop();
      else {
        const value = directive === "else" ? true : holds(rest, setting);
        branch.now = and(branch.outside, and(not(branch.earlier), value));
        branch.earlier = or(branch.earlier, value);
        branch.condition = directive === "else" ? `#else of #if ${branch.first}` : `#elseif ${rest.trim()}`;
      }
      return blank;
    }
    if (branch?.now === false) return blank;
    if (branch?.now === null) unsure.push({ from, to: index, condition: branch.condition });
    return line;
  });
  return { code: kept.join("\n"), unsure };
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
export const viewsIn = (/** @type {string} */ file) => structsIn(codeOnly(fs.readFileSync(file, "utf8")), "View").map(({ name }) => name);

/** The structs in some code that say they are one of these, such as "View|Shape". `own`: only for its file or the type around it. */
export const structsIn = (/** @type {string} */ code, /** @type {string} */ protocols) =>
  [...code.matchAll(new RegExp(`((?:\\b(?:file)?private\\s+)?)\\bstruct (\\w+)(?:<[^>]*>)?\\s*:\\s*[^{]*\\b(?:${protocols})\\b`, "g"))]
    .map(([, hidden, name], i, all) => ({ name, index: all[i].index, own: Boolean(hidden) || depthAt(code, all[i].index) > 0 }))
    .filter(({ name }) => !/_Previews$/.test(name));

const depthAt = (/** @type {string} */ code, /** @type {number} */ index) => [...code.slice(0, index)].reduce((depth, c) => depth + (c === "{" ? 1 : c === "}" ? -1 : 0), 0);

/** The types and extensions at the top of some code, each with all of its text and its line, counted from 0. A name can come more than once. */
export function declarationsIn(/** @type {string} */ code) {
  /** @type {{ name: string, body: string, line: number }[]} */
  const found = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < code.length; i++) {
    if (code[i] === "{" && depth++ === 0 && start < 0) start = i;
    if (code[i] !== "}" || --depth) continue;
    const before = code.slice(0, start);
    const head = /\b(?:struct|class|enum|actor|extension)\s+(\w+)[^{}]*$/.exec(before);
    if (head) found.push({ name: head[1], body: code.slice(head.index, i + 1), line: lineAt(code, head.index) - 1 });
    start = -1;
  }
  return found;
}
