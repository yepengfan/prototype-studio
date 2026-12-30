// Preview runtime, copied from the design-prototype skill. Do not edit: it is
// refreshed on every run. Prototypes import it as "@prototype/runtime".
import { Component, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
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

export function mount(flow: Flow, providers: ComponentType<{ children: ReactNode }>[]) {
  start = flow.start;
  (window as unknown as { __prototype: unknown }).__prototype = { start, pages: Object.keys(flow.pages) };
  show(readHash());
  // The collection and the walkthrough open a page by changing the hash.
  window.addEventListener("hashchange", () => {
    trail = [];
    show(readHash());
  });
  createRoot(document.getElementById("root")!).render(
    <Boundary>
      {providers.reduceRight<ReactNode>((page, Provider) => <Provider>{page}</Provider>, <Preview flow={flow} />)}
    </Boundary>,
  );
}
