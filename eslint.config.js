import js from "@eslint/js";
import globals from "globals";
import ts from "typescript-eslint";

export default ts.config(
  { ignores: ["**/node_modules/", "**/.cache/", "**/dist/", "examples/shop/.prototypes/systems/", "examples/shop/.prototypes/runtime/"] },
  js.configs.recommended,
  ts.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: { "@typescript-eslint/no-explicit-any": "off", "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }] },
  },
  { files: ["skills/design-prototype/template/collection/*.js", "**/*.tsx"], languageOptions: { globals: globals.browser } },
  // Callbacks passed to page.evaluate run in the browser.
  { files: ["skills/design-prototype/scripts/runners/browser/walk.mjs", "tests/e2e/*.mjs"], languageOptions: { globals: globals.browser } },
  // The starter walk shows what is available before the agent uses it.
  { files: ["skills/design-prototype/template/prototype/walk.mjs"], rules: { "@typescript-eslint/no-unused-vars": "off" } },
);
