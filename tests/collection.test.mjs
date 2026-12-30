import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

/** Loads the page's labels as a browser with this language would. */
async function strings(/** @type {string} */ language) {
  Object.defineProperty(globalThis, "navigator", { value: { language }, configurable: true });
  const file = `../skills/design-prototype/template/collection/strings.js?${language}`;
  return await import(file);
}

/** Every label with its path; functions are called so their text is compared too. */
function labels(/** @type {any} */ value, at = "") {
  /** @type {[string, string][]} */
  const found = [];
  if (typeof value === "object") for (const [key, child] of Object.entries(value)) found.push(...labels(child, `${at}.${key}`));
  else found.push([at, typeof value === "function" ? value("", "") : value]);
  return found;
}

test("the collection page is complete in English and Chinese", async () => {
  const english = await strings("en-GB");
  const chinese = await strings("zh-TW");
  assert.deepEqual(labels(english.t).map(([key]) => key), labels(chinese.t).map(([key]) => key));
  for (const [key, text] of labels(english.t)) assert.doesNotMatch(text, /\p{Script=Han}/u, key);
  assert.equal(chinese.t.status.pending, "待审核");
});

test("every step the walk can record has a label", async () => {
  const walk = fs.readFileSync(new URL("../skills/design-prototype/template/swiftui/runtime/PrototypeWalk.swift", import.meta.url), "utf8");
  const kinds = new Set([...walk.matchAll(/"kind": "(\w+)"/g)].map(([, kind]) => kind));
  assert.ok(kinds.size >= 5);
  const { t } = await strings("en");
  for (const kind of kinds) if (kind !== "tap") assert.match(t.step[kind]("x"), /^Continue/, kind);
});

test("the browser language decides, with English for everything else", async () => {
  /** @type {[string, string, string][]} */
  const cases = [["zh", "zh-CN", "原型集"], ["zh-HK", "zh-CN", "原型集"], ["en-AU", "en-AU", "Prototypes"], ["fr-FR", "en", "Prototypes"], ["ja", "en", "Prototypes"]];
  for (const [language, locale, title] of cases) {
    const page = await strings(language);
    assert.deepEqual([page.locale, page.t.title], [locale, title], language);
  }
});
