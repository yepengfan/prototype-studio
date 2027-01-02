// What a comment or a question is about: the whole flow, a page, a state of it, or a new component.
import { setName } from "./clicks.js";
import { h, sync } from "./dom.js";
import { t } from "./strings.js";

/** The pages, and the new components. Each of those has a sheet of samples, under "+" and its name. */
export const viewsOf = (p) => [...p.pages, ...p.components.map((c) => ({ id: `+${c.name}`, title: c.title, component: c }))];
export const pageTitle = (p, id) => viewsOf(p).find((x) => x.id === id)?.title ?? id;
export const stateTitle = (p, page, id) => p.pages.find((x) => x.id === page)?.states?.find((x) => x.id === id)?.title ?? id;
/** In words. */
export const describeTarget = (p, { page, state, set }) => (!page ? t.wholeFlow : page.startsWith("+") ? t.componentNamed(pageTitle(p, page).replace(/^\+/, "")) : state ? `${pageTitle(p, page)}: ${stateTitle(p, page, state)}` : pageTitle(p, page)) + (set ? ` (${setName(p, set)})` : "");

/** As the server takes it. */
export const toSend = ({ page, state, set, text }) => ({ page: page || null, ...(state ? { state } : {}), ...(set ? { set } : {}), text: text.trim() });

/** The agent may have removed a page since a draft was written; keep the text, drop the target. */
export function dropMissing(p, draft, none) {
  const page = viewsOf(p).find((x) => x.id === draft.page);
  if (!page) draft.page = none;
  if (draft.state && !page?.states?.some((x) => x.id === draft.state)) delete draft.state;
  if (draft.set && !p.walk?.[draft.set]) delete draft.set;
}

/** A choice of all of them. */
export function createPicker(id, label, onPick) {
  const select = h("select", { id, onchange: () => {
    const [page, state = ""] = select.value.split("/");
    onPick({ page, state });
  } });
  return {
    field: h("div", { className: "field" }, h("label", { htmlFor: id }, label), select),
    draw(p, { page, state }) {
      const targets = viewsOf(p).flatMap((x) => [{ page: x.id }, ...(x.states ?? []).map((s) => ({ page: x.id, state: s.id }))]);
      const options = targets.map((c) => [c.state ? `${c.page}/${c.state}` : c.page, describeTarget(p, c)]);
      sync(select, options, () => [["", t.wholeFlow], ...options].map(([value, text]) => h("option", { value }, text)));
      select.value = state ? `${page}/${state}` : (page ?? "");
    },
  };
}
