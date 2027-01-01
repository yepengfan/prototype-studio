// New components: what the project did not have, so the agent built it for this prototype.
// Each has a view of its own, next to the pages, with samples and the reason for it.
import { h, sync } from "./dom.js";
import { t } from "./strings.js";
import { pageTitle } from "./target.js";

/** In the code here, whether it is merged or not. */
const isHere = (c) => Boolean(c.added) && c.added.state !== "gone";
const isMerged = (c) => c.added?.state === "merged";
export const newMark = (c) => h("span", { className: `mark new${isMerged(c) ? " added" : ""}` }, isMerged(c) ? t.inProject : t.newComponent);

/** What still has to be proposed to the project. */
export const notProposed = (p) => p.components.filter((c) => !isHere(c));

/** One line of "how to use", also for a page. */
export function howLine(p, how) {
  const { text, appOnly } = typeof how === "string" ? { text: how } : how;
  return h("li", {}, text, appOnly && !p.live && [" ", h("span", { className: "mark" }, p.open ? t.onlyInApp : t.notInPictures)]);
}

/** Said next to the button, before the user clicks. Null when an approval starts nothing. */
export function approvalNote(p) {
  const list = notProposed(p);
  if (!list.length || p.status === "approved") return null;
  return [h("p", {}, t.starts(list.length), " ", h("strong", {}, list.map((c) => c.title).join(", "))), h("p", {}, t.startsThen(list.length))];
}

const place = (p, c) => {
  if (!c.added) return p.status === "approved" ? t.place.approved : t.place.none;
  return [t.place[c.added.state](c.added), c.added.parameters && ` ${t.parametersChanged(c.added.parameters)}`];
};

/** @param open  Shows another page or component. */
export function createComponentPanel(open) {
  const root = h("section", {});
  const link = (title, id) => h("button", { className: "link", onclick: () => open(id) }, title);

  const about = (p, c) => {
    const pages = [...new Set(c.seenOn.map((image) => image.split("--")[0]))];
    return [
      h("div", { className: "component-head" }, newMark(c), h("h3", {}, c.title), h("code", {}, c.name)),
      h("dl", { className: "facts" }, [
        [t.why, c.why],
        [t.closest, c.closest || t.noClosest],
        [t.usedOn, pages.flatMap((id, i) => [i > 0 && ", ", link(pageTitle(p, id), id)])],
        c.howTo && [t.howTo, h("ul", { className: "how" }, c.howTo.map((how) => howLine(p, how)))],
        c.alsoIn.length > 0 && [t.alsoIn, c.alsoIn.flatMap((other, i) => [i > 0 && ", ", h("a", { href: `#/p/${other.id}` }, other.name)])],
        [t.whereItIs, place(p, c)],
      ].filter(Boolean).map(([label, value]) => h("div", {}, h("dt", {}, label), h("dd", {}, value)))),
    ];
  };

  return {
    root,
    draw(p, page, state) {
      const own = p.components.find((c) => `+${c.name}` === page);
      const image = state ? `${page}--${state}` : page;
      const here = p.components.filter((c) => c.seenOn.includes(image));
      root.hidden = !own && !here.length;
      root.className = own ? "component" : "new-here";
      sync(root, [p.components, p.pages, p.status, own?.name, here.map((c) => c.name)], () =>
        own ? about(p, own) : [h("span", {}, t.usesNew(here.length)), ...here.map((c) => link(c.title, `+${c.name}`))]);
    },
  };
}
