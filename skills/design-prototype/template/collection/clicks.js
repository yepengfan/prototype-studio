// The screens of a walkthrough as a clickable prototype: tap where the
// walkthrough tapped and see the screen it led to. Needs no simulator.
import { fill, h, option, screenUrl, svg } from "./dom.js";
import { t } from "./strings.js";
import { pageTitle } from "./target.js";

/** Fingers are bigger than some controls; a pointer is not. */
const TOUCH = { phone: 44, window: 0 };
/** A set is a look, with its size where there is more than one: "dark", "dark-large" or "dark-1000x700". */
const partsOf = (set) => {
  const [look, size = ""] = set.split("-");
  return { look, size };
};
const joined = (look, size) => (size ? `${look}-${size}` : look);
/** Whether the pictures come in more than one size. Then the usual iPhone, whose sets do not name theirs, needs its own said too. */
const hasSizes = (p) => new Set(Object.keys(p.walk ?? {}).map((set) => partsOf(set).size)).size > 1;
const sizeName = (p, size, set) => t.windowSizes[size] ?? (size || (hasSizes(p) ? p.walk[set]?.size.join("x") : "") || "").replace("x", " \u00d7 ");
export const setName = (p, set) => {
  const { look, size } = partsOf(set);
  return [t.sets[look] ?? look, sizeName(p, size, set)].filter(Boolean).join(", ");
};
const imageOf = (page, state) => (state ? `${page}--${state}` : page);

/**
 * @param getPrototype  The prototype as last loaded.
 * @param onMove  Called when the user reaches another screen by clicking.
 */
export function createClicks(getPrototype, onMove) {
  let set = Object.keys(getPrototype().walk)[0];
  /** What the user picked. A state that was only taken in light shows in light, and the next one is back in this. */
  let chosen = set;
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
  /** Of the picture on show. The samples of a component are as tall as they need to be. */
  const sizeNow = () => screen().size ?? recording().size;
  const sets = () => Object.keys(getPrototype().walk);
  const find = (target, page, state) => getPrototype().walk[target]?.screens.findIndex((s) => s.image === imageOf(page, state)) ?? -1;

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

  /** What was dragged, an arrow, and where it was let go. */
  function arrow({ frame: [x, y, width, height], end: [endX, endY] }, [wide, tall]) {
    const from = [x + width / 2, y + height / 2];
    const far = Math.hypot(endX - from[0], endY - from[1]);
    const angle = (Math.atan2(endY - from[1], endX - from[0]) * 180) / Math.PI;
    return svg("svg", { class: "drag", viewBox: `0 0 ${wide} ${tall}`, "aria-hidden": "true" },
      ...["ground", "landing"].map((part) => svg("rect", { class: part, x: endX - width / 2, y: endY - height / 2, width, height, rx: 7 })),
      ...["halo", "line"].map((part) => svg("g", { class: part, transform: `translate(${from}) rotate(${angle})` },
        svg("circle", { r: 4 }),
        svg("path", { d: `M0 0H${far - 2}M${far - 9} -6L${far} 0L${far - 9} 6` }))));
  }

  /** In words: what it was dropped on, or how far it went. */
  const dragged = ({ label, goal, frame: [x, y, width, height], end: [endX, endY] }) => (goal ? t.dragTo(label, goal) : t.dragBy(label, Math.round(endX - x - width / 2), Math.round(endY - y - height / 2)));

  function spot(action, size) {
    const { frame: [x, y, width, height], label, to } = action;
    const grow = (start, length, limit) => {
      const wanted = Math.min(Math.max(length, TOUCH[kind]), limit);
      const from = Math.min(Math.max(0, start - (wanted - length) / 2), limit - wanted);
      return [(from / limit) * 100, (wanted / limit) * 100];
    };
    const [left, w] = grow(x, width, size[0]);
    const [top, high] = grow(y, height, size[1]);
    const node = h("button", { className: "spot", "aria-label": action.kind === "drag" ? dragged(action) : (kind === "window" ? t.click : t.tap)(label), title: label, onclick: () => go(to) });
    node.style.cssText = `left:${left}%;top:${top}%;width:${w}%;height:${high}%`;
    return node;
  }

  function draw() {
    const p = getPrototype();
    const size = sizeNow();
    const { image, page, actions } = screen();
    const samples = page.startsWith("+");
    device.classList.toggle("samples", samples);
    const url = screenUrl(p, set, image);
    if (picture.getAttribute("src") !== url) picture.src = url;
    picture.alt = t.screenshotAlt(pageTitle(p, page), setName(p, set));
    const taps = actions.filter((a) => a.frame);
    // A drag needs words as well: its arrow only shows on request, and the same thing can often be clicked too.
    const drags = actions.filter((a) => a.kind === "drag");
    const arrows = new Map(drags.map((a) => [a, arrow(a, size)]));
    // Small controls inside large ones, such as a button in a row, stay reachable.
    const area = (a) => a.frame[2] * a.frame[3];
    fill(spots, ...arrows.values(), ...taps.toSorted((a, b) => Number(b.kind === "drag") - Number(a.kind === "drag") || area(b) - area(a)).map((a) => spot(a, size)));
    device.classList.toggle("hints", hints);

    const { look, size: its } = partsOf(set);
    const parts = (part) => [...new Set(sets().map((s) => partsOf(s)[part]))];
    const pick = (s, wanted = s) => () => {
      const target = sameMoment(s, screen());
      set = s;
      chosen = wanted;
      trail = [];
      move(target);
    };
    /** There is no such picture, on purpose: the state on show was only taken in light. */
    const without = (s) => !image.startsWith("steps/") && !p.walk[s].screens.some((other) => other.image === image);
    fill(lookBar, ...parts("look").map((l) => {
      const button = option(t.sets[l] ?? l, l === look, pick(joined(l, its)));
      button.disabled = l !== look && without(joined(l, its));
      if (button.disabled) button.title = t.lightOnlyHint;
      return button;
    }));
    // Another size leaves the look alone, also the one that waits behind a state that is only there in light.
    fill(sizeBar, ...parts("size").map((s) => option(sizeName(p, s, joined(look, s)), s === its, pick(joined(look, s), joined(partsOf(chosen).look, s)))));
    sizeBar.hidden = !hasSizes(p) && kind === "phone";
    fill(wideButton, wide ? t.narrower : t.wider);
    wideButton.setAttribute("aria-pressed", String(wide));
    fill(hintButton, hints ? t.hideSpots : t.showSpots);
    hintButton.setAttribute("aria-pressed", String(hints));
    hintButton.hidden = !taps.length;

    next.hidden = samples;
    fill(next,
      h("button", { className: "button step", disabled: !trail.length, onclick: () => move(trail.pop()) }, t.previous),
      actions.filter((a) => !a.frame || a.kind === "drag").map((a) => {
        const show = (on) => () => arrows.get(a)?.classList.toggle("shown", on);
        return h("button", { className: "button step go", onclick: () => go(a.to), onpointerenter: show(true), onpointerleave: show(false), onfocus: show(true), onblur: show(false) }, t.step[a.kind](a.kind === "drag" ? dragged(a) : a.label));
      }),
      !actions.length && h("span", { className: "muted" }, t.walkEnds),
      !actions.length && h("button", { className: "button step go", onclick: () => ((trail = []), move(0)) }, t.startAgain),
      taps.length > 0 && taps.length === actions.length && !drags.length && h("span", { className: "muted" }, t.tapHint),
    );
    // The next screens are known, so moving on never waits for a picture.
    for (const a of actions) new Image().src = screenUrl(p, set, recording().screens[a.to].image);
  }

  return {
    stage,
    next,
    controls: [lookBar, sizeBar, hintButton, wideButton],
    /** A Mac window has four looks or more, and a comment is often about one of them. */
    look: () => (kind === "window" || hasSizes(getPrototype()) ? set : undefined),
    /** Some looks have no picture of this state, because the prototype asks for light mode only. */
    lightOnly: (page, state) => sets().some((s) => find(s, page, state) < 0) && sets().some((s) => find(s, page, state) >= 0),
    /** Page and state on show. In between two named screens there is no state. */
    where: () => ({ page: screen().page, state: screen().image.startsWith("steps/") ? null : (screen().state ?? "") }),
    show(page, state) {
      const { size } = partsOf(chosen);
      const has = (s) => find(s, page, state) >= 0;
      set = [chosen, ...sets().filter((s) => partsOf(s).size === size), ...sets()].find(has) ?? set;
      const found = find(set, page, state);
      at = found >= 0 ? found : Math.min(at, recording().screens.length - 1);
      trail = [];
      draw();
    },
    draw,
    layout(room, height) {
      const [w, tall] = sizeNow();
      const samples = screen().page.startsWith("+");
      // Phones of different sizes are drawn to one scale, so a small one looks small.
      const tallest = Math.max(...Object.values(getPrototype().walk).map((r) => r.size[1]));
      // Nothing to gain when the picture has its full size already.
      wideButton.hidden = kind === "phone" || (!wide && room >= w);
      const scale = Math.min(1, room / w, kind === "window" || samples ? 1 : Math.max(480, height - 64) / tallest);
      device.style.width = `${w * scale}px`;
      device.style.height = `${tall * scale}px`;
      // An iPhone with a home button has a screen with square corners.
      device.style.setProperty("--corner", `${(tall < 2 * w ? 6 : 46) * scale}px`);
    },
    /** The prototype was checked again: stay on the page if it still exists. */
    update(page, state) {
      if (!getPrototype().walk[chosen]) chosen = sets()[0];
      if (!getPrototype().walk[set]) set = chosen;
      if (at >= recording().screens.length) at = 0;
      this.show(page, state ?? "");
    },
  };
}
