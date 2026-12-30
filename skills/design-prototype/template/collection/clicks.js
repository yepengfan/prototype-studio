// The screens of a walkthrough as a clickable prototype: tap where the
// walkthrough tapped and see the screen it led to. Needs no simulator.
import { fill, h, option, screenUrl } from "./dom.js";
import { t } from "./strings.js";

/** Fingers are bigger than some controls; a pointer is not. */
const TOUCH = { phone: 44, window: 0 };
/** A set is an appearance, for a Mac window with its size: "dark" or "dark-large". */
export const setName = (set) => set.split("-").map((part, i) => (i ? t.windowSizes : t.sets)[part] ?? part).join(", ");

/**
 * @param getPrototype  The prototype as last loaded.
 * @param onMove  Called when the user reaches another screen by clicking.
 */
export function createClicks(getPrototype, onMove) {
  let set = Object.keys(getPrototype().walk)[0];
  let at = 0;
  /** Screens the user came through, for the way back. */
  let trail = [];
  let hints = false;
  /** A Mac window brings its own frame and shadow, and is meant to be read, so it may take the whole width. */
  const kind = getPrototype().platform === "swiftui-mac" ? "window" : "phone";
  let wide = false;

  const picture = h("img", { draggable: false });
  const spots = h("div", { className: "spots" });
  const device = h("div", { className: `device ${kind}`, onclick: miss }, picture, spots);
  const stage = h("div", { className: "stage" }, device);
  const next = h("div", { className: "next" });
  const lookBar = h("div", { className: "segmented", role: "group", "aria-label": t.appearance });
  const sizeBar = h("div", { className: "segmented", role: "group", "aria-label": t.windowSize });
  const wideButton = h("button", { className: "link wider", hidden: kind === "phone", onclick: () => {
    wide = !wide;
    stage.closest(".columns").classList.toggle("wide", wide);
    draw();
    onMove();
  } });
  const hintButton = h("button", { className: "link hint", onclick: () => ((hints = !hints), draw()) });

  const recording = () => getPrototype().walk[set];
  const screen = () => recording().screens[at];

  function go(to) {
    trail.push(at);
    move(to);
  }

  function move(to) {
    at = to;
    draw();
    onMove();
  }

  /** The place in another set that shows the same moment of the walkthrough. */
  function sameMoment(target, from) {
    const { screens } = getPrototype().walk[target];
    const found = [(s) => s.image === from.image && !s.image.startsWith("steps/"), (s) => s.keys.some((key) => from.keys.includes(key)), (s) => s.page === from.page && s.state === from.state, (s) => s.page === from.page];
    for (const fits of found) if (screens.some(fits)) return screens.findIndex(fits);
    return 0;
  }

  /** Clicked beside every control: show where it would have worked. */
  function miss(event) {
    if (event.target.closest(".spot")) return;
    for (const node of [device, next]) {
      node.classList.remove("flash");
      void node.offsetWidth; // Restarts the animation when clicking again.
      node.classList.add("flash");
    }
  }

  function spot({ frame: [x, y, width, height], label, to }, size) {
    const grow = (start, length, limit) => {
      const wanted = Math.min(Math.max(length, TOUCH[kind]), limit);
      const from = Math.min(Math.max(0, start - (wanted - length) / 2), limit - wanted);
      return [(from / limit) * 100, (wanted / limit) * 100];
    };
    const [left, w] = grow(x, width, size[0]);
    const [top, high] = grow(y, height, size[1]);
    const node = h("button", { className: "spot", "aria-label": (kind === "window" ? t.click : t.tap)(label), title: label, onclick: () => go(to) });
    node.style.cssText = `left:${left}%;top:${top}%;width:${w}%;height:${high}%`;
    return node;
  }

  function draw() {
    const p = getPrototype();
    const { size } = recording();
    const { image, page, actions } = screen();
    const url = screenUrl(p, set, image);
    if (picture.getAttribute("src") !== url) picture.src = url;
    picture.alt = t.screenshotAlt(p.pages.find((x) => x.id === page)?.title ?? page, setName(set));
    const taps = actions.filter((a) => a.frame);
    // Small controls inside large ones, such as a button in a row, stay reachable.
    fill(spots, ...taps.toSorted((a, b) => b.frame[2] * b.frame[3] - a.frame[2] * a.frame[3]).map((a) => spot(a, size)));
    device.classList.toggle("hints", hints);

    const [look, windowSize] = set.split("-");
    const parts = (at) => [...new Set(Object.keys(p.walk).flatMap((s) => s.split("-")[at] ?? []))];
    const pick = (s) => () => {
      const target = sameMoment(s, screen());
      set = s;
      trail = [];
      move(target);
    };
    fill(lookBar, ...parts(0).map((l) => option(t.sets[l] ?? l, l === look, pick(windowSize ? `${l}-${windowSize}` : l))));
    fill(sizeBar, ...parts(1).map((s) => option(t.windowSizes[s] ?? s, s === windowSize, pick(`${look}-${s}`))));
    sizeBar.hidden = !windowSize;
    fill(wideButton, wide ? t.narrower : t.wider);
    wideButton.setAttribute("aria-pressed", String(wide));
    fill(hintButton, hints ? t.hideSpots : t.showSpots);
    hintButton.setAttribute("aria-pressed", String(hints));
    hintButton.hidden = !taps.length;

    fill(next,
      h("button", { className: "button step", disabled: !trail.length, onclick: () => move(trail.pop()) }, t.previous),
      actions.filter((a) => !a.frame).map((a) => h("button", { className: "button step go", onclick: () => go(a.to) }, t.step[a.kind](a.label))),
      !actions.length && h("span", { className: "muted" }, t.walkEnds),
      !actions.length && h("button", { className: "button step go", onclick: () => ((trail = []), move(0)) }, t.startAgain),
      taps.length > 0 && taps.length === actions.length && h("span", { className: "muted" }, t.tapHint),
    );
    // The next screens are known, so moving on never waits for a picture.
    for (const a of actions) new Image().src = screenUrl(p, set, recording().screens[a.to].image);
  }

  return {
    stage,
    next,
    controls: [lookBar, sizeBar, hintButton, wideButton],
    /** A Mac window has four looks, and a comment is often about one of them. */
    look: () => (kind === "window" ? set : undefined),
    /** Page and state on show. In between two named screens there is no state. */
    where: () => ({ page: screen().page, state: screen().image.startsWith("steps/") ? null : (screen().state ?? "") }),
    show(page, state) {
      const name = state ? `${page}--${state}` : page;
      const found = recording().screens.findIndex((s) => s.image === name);
      if (found >= 0) at = found;
      trail = [];
      draw();
    },
    draw,
    layout(room, height) {
      const [w, tall] = recording().size;
      // Nothing to gain when the picture has its full size already.
      wideButton.hidden = kind === "phone" || (!wide && room >= w);
      const scale = Math.min(1, room / w, kind === "window" ? 1 : Math.max(480, height - 64) / tall);
      device.style.width = `${w * scale}px`;
      device.style.height = `${tall * scale}px`;
      device.style.setProperty("--corner", `${46 * scale}px`);
    },
    /** The prototype was checked again: stay on the page if it still exists. */
    update(page, state) {
      if (!getPrototype().walk[set]) set = Object.keys(getPrototype().walk)[0];
      if (at >= recording().screens.length) at = 0;
      this.show(page, state ?? "");
    },
  };
}
