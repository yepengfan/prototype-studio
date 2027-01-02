// Preview runtime, copied from the design-prototype skill. Do not edit: it is
// refreshed on every run. Prototypes import it as "@prototype/runtime".
import { Component, useEffect, useRef, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

export type Params = Record<string, string>;
export type Flow = { start: string; pages: Record<string, ComponentType> };

/** Declare the pages of a prototype. Keys must match the page ids in prototype.json. */
export const defineFlow = (flow: Flow) => flow;

type Location = { page: string; params: Params };

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const notify = () => listeners.forEach((listener) => listener());

let start = "";
let current: Location = { page: "", params: {} };
let trail: Location[] = [];

function readHash(): Location {
  const [page, query] = window.location.hash.replace(/^#\/?/, "").split("?");
  return { page: page || start, params: Object.fromEntries(new URLSearchParams(query)) };
}

function show(next: Location) {
  current = next;
  const query = new URLSearchParams(next.params).toString();
  // Replace, never push: inside the collection the preview shares the tab's
  // history, and pushing would hijack the browser's back button.
  window.history.replaceState(null, "", `#/${next.page}${query ? `?${query}` : ""}`);
  document.documentElement.dataset.page = next.page;
  window.parent.postMessage({ type: "prototype:page", page: next.page }, "*");
  notify();
}

/** Move to a page. Params are plain strings, for example an id or `state`. */
export function go(page: string, params: Params = {}) {
  trail.push(current);
  show({ page, params });
  window.scrollTo(0, 0);
}

/** Return to the previous page, or to the start page when there is none. */
export function back() {
  show(trail.pop() ?? { page: start, params: {} });
  window.scrollTo(0, 0);
}

/** Current page and params, plus `go` and `back`. `params.state` selects a declared page state. */
export function useNav() {
  const location = useSyncExternalStore(subscribe, () => current);
  return { ...location, go, back };
}

/**
 * Mock data shared by every page of the flow:
 *   export const useOrders = createData([{ id: "1", status: "open" }]);
 *   const [orders, setOrders] = useOrders();
 * Changes last until the preview is reloaded.
 */
export function createData<T>(initial: T) {
  let value = initial;
  const set = (update: T | ((previous: T) => T)) => {
    value = typeof update === "function" ? (update as (previous: T) => T)(value) : update;
    notify();
  };
  return () => [useSyncExternalStore(subscribe, () => value), set] as const;
}

/** One sample of a new component, in `components/<Name>/<Name>.samples.tsx`. */
export function Sample({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section data-sample={title} style={{ display: "block" }}>
      <h2 style={{ margin: "0 0 12px", font: "600 13px/1.4 system-ui, sans-serif", opacity: 0.65 }}>{title}</h2>
      {children}
    </section>
  );
}

/** A component that only this prototype has, and its samples. The generated entry names them. */
type NewComponent = { name: string; component: unknown; samples: ComponentType };

/** All samples of one component below each other, as tall as they need to be, also where a phone's page fills the screen. */
const sheetOf = (Samples: ComponentType) => () => {
  const root = useRef<HTMLElement>(null);
  // The review page shows all of it at once, and only the sheet knows how tall that is.
  useEffect(() => {
    const tell = () => window.parent.postMessage({ type: "prototype:height", page: current.page, width: window.innerWidth, height: Math.ceil(root.current?.getBoundingClientRect().height ?? 0) }, "*");
    const observer = new ResizeObserver(tell);
    if (root.current) observer.observe(root.current);
    window.addEventListener("resize", tell);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", tell);
    };
  }, []);
  return (
    <main ref={root} data-samples="" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 32, padding: 24 }}>
      <style>{"html,body{height:auto!important;overflow:visible!important}#root{display:block!important;height:auto!important}"}</style>
      <Samples />
    </main>
  );
};

type Fiber = { type: unknown; elementType: unknown; child: Fiber | null; sibling: Fiber | null };

/** Which of the new components React is showing right now. */
function shownNow(root: unknown, list: NewComponent[]) {
  const found = new Set<string>();
  const visit = (first: Fiber | null) => {
    for (let fiber = first; fiber; fiber = fiber.sibling) {
      for (const { name, component } of list) if (fiber.type === component || fiber.elementType === component) found.add(name);
      visit(fiber.child);
    }
  };
  visit((root as { _internalRoot?: { current: Fiber } })._internalRoot?.current ?? null);
  return [...found];
}

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    const error = this.state.error as Error | null;
    return error ? <pre style={{ padding: 16, whiteSpace: "pre-wrap" }}>{String(error.stack ?? error)}</pre> : this.props.children;
  }
}

function Preview({ flow }: { flow: Flow }) {
  const { page } = useNav();
  const Page = flow.pages[page];
  if (!Page) throw new Error(`Unknown page "${page}". Pages: ${Object.keys(flow.pages).join(", ")}`);
  return <Page key={page} />;
}

export function mount(flow: Flow, providers: ComponentType<{ children: ReactNode }>[], components: NewComponent[] = []) {
  start = flow.start;
  const root = createRoot(document.getElementById("root")!);
  const all = { ...flow, pages: { ...flow.pages, ...Object.fromEntries(components.map((c) => [`+${c.name}`, sheetOf(c.samples)])) } };
  (window as unknown as { __prototype: unknown }).__prototype = { start, pages: Object.keys(flow.pages), shownNow: () => shownNow(root, components) };
  show(readHash());
  // The collection and the walkthrough open a page by changing the hash.
  window.addEventListener("hashchange", () => {
    trail = [];
    show(readHash());
  });
  root.render(
    <Boundary>
      {providers.reduceRight<ReactNode>((page, Provider) => <Provider>{page}</Provider>, <Preview flow={all} />)}
    </Boundary>,
  );
}
