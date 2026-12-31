// Says truthfully whether the agent knows, and if not, gives the user the words for it.
import { h, sync } from "./dom.js";
import { t } from "./strings.js";

export function createTell() {
  const message = h("p", { role: "status" });
  const line = h("div", { className: "copy" });
  const root = h("div", { className: "tell", hidden: true }, message, line);

  function copyLine(text) {
    const code = h("code", {}, text);
    const button = h("button", { className: "link", onclick: async () => {
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = t.copied;
        setTimeout(() => (button.textContent = t.copy), 2000);
      } catch {
        getSelection().selectAllChildren(code); // No permission: ready for the user's own copy.
      }
    } }, t.copy);
    return [code, button];
  }

  return {
    root,
    /** @param {string} words  Empty: nothing to say. @param {string} [text]  What to tell the agent. */
    draw(words, text = "") {
      root.hidden = !words;
      line.hidden = !text;
      root.classList.toggle("todo", Boolean(text));
      sync(message, words, () => words);
      sync(line, text, () => (text ? copyLine(text) : []));
    },
  };
}
