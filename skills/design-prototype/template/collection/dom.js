/** Create an element. Text always goes through text nodes, never through HTML. */
export function h(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node && key !== "list") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  return fill(node, ...children);
}

/** The same for a drawing. Its attributes are text, and its elements live in a namespace of their own. */
export function svg(tag, attributes, ...children) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return fill(node, ...children);
}

/** Replace a node's children, skipping the empty results of conditions. The keyboard focus stays in its place. */
export function fill(node, ...children) {
  const place = focusIn(node);
  node.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  if (place) focusAt(node, place);
  return node;
}

/** The way from `node` down to the focused element, as child positions. */
function focusIn(node) {
  const focused = document.activeElement;
  if (!focused || focused === node || !node.contains(focused)) return null;
  const path = [];
  for (let at = focused; at !== node; at = at.parentElement) path.unshift([...at.parentElement.children].indexOf(at));
  return { path, tag: focused.tagName };
}

function focusAt(node, { path, tag }) {
  const target = path.reduce((at, index) => at?.children[index], node);
  if (target?.tagName === tag) target.focus({ preventScroll: true });
}

const shown = new WeakMap();
/** Fill a node only when `value`, which decides its content, has changed since the last time. */
export function sync(node, value, children) {
  const key = JSON.stringify(value) ?? "";
  if (shown.get(node) === key) return node;
  shown.set(node, key);
  return fill(node, ...[children()].flat());
}

/** One choice of a group of buttons. */
export const option = (label, on, pick) => h("button", { "aria-pressed": String(on), onclick: pick }, label);

export const screenUrl = (p, size, name) => `/screens/${p.id}/${size}/${name.split("/").map(encodeURIComponent).join("/")}.${p.picture}?v=${p.revision}`;
