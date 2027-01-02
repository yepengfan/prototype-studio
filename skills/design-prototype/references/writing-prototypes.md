# Writing a web or mobile prototype

For SwiftUI, read [swiftui.md](swiftui.md) (iPhone) or [swiftui-mac.md](swiftui-mac.md) (Mac) instead.

```
.prototypes/<id>/
  prototype.json   what it is: shown on the card, drives the check
  flow.tsx         page ids -> page components
  data.ts          one set of mock data for all pages
  pages/*.tsx      the pages
  components/      only for new components, one folder each
  walk.mjs         clicks through the flow like a user
  screens/         written by check, never by hand
```

Add more files if it helps. Import only the design system, `react`, `@prototype/runtime`, the prototype's own files and, on mobile, layout primitives from `react-native` (`View`, `ScrollView`, `FlatList`, `Image`, ...).

## prototype.json

```json
{
  "id": "refund-desk",
  "name": "Refunds",
  "description": "Support finds an order and refunds it.",
  "platform": "web",
  "system": "shadcn",
  "pages": [
    {
      "id": "orders", "title": "Orders",
      "howTo": ["Click an order number to open the order", "Type part of a customer's name to find one"],
      "states": [{ "id": "empty", "title": "No orders" }]
    },
    { "id": "order", "title": "Order", "params": { "id": "SO-1042" } }
  ],
  "flow": [{ "from": "orders", "to": "order", "action": "Click an order" }],
  "missing": [{ "name": "Timeline", "note": "Not in shadcn/ui; the order history is a plain list for now." }]
}
```

- Write names, titles and notes in the user's language. The same goes for the prototype's own text.
- `howTo` tells the reviewer what can be done on the page, and how. It is shown above the picture. One to three short lines per page; `check` warns when a page has none. Start with what cannot be seen on the screen: shortcuts, dragging, double and right clicks, gestures. Do not explain what a label already says. Only write what really works in the prototype. A state may have its own `howTo`, shown instead of the page's.
- `params` are the defaults used when a reviewer opens a page directly.
- `states` are extra versions of a page. Each gets its own screenshot.
- `components` declares what you built because neither the project nor the library has it: [new-components.md](new-components.md).
- `missing` lists what the system lacks and you deliberately did not build, and what you did instead.
- Leave `checked` alone; `check` writes it.

## Pages

```tsx
import { useNav } from "@prototype/runtime";
import { Button } from "@/components/ui/button";
import { useOrders } from "../data";

export function Orders() {
  const { go, back, params } = useNav();
  const [orders, setOrders] = useOrders();
  const shown = params.state === "empty" ? [] : orders;
  return shown.map((order) => <Button key={order.id} onClick={() => go("order", { id: order.id })}>{order.id}</Button>);
}
```

- `go(page, params)` moves on, `back()` returns. Params are strings.
- `params.state` holds the id of a declared state, or nothing.
- A page must render when opened directly, so fall back to a default item when an id is unknown.
- `createData(initial)` in `data.ts` returns a hook like `useState`, shared by all pages. A change on one page must show on the others. Use believable names, amounts and dates, including a long one.
- Make the whole main path work, including validation and confirmation. No dead buttons: leave out what does nothing.

## Look

- Use the system's variables for colour, radius and font. Do not hardcode colours.
- Plain elements (`div`, `main`, `h1`, `p`, `ul`, or `View` on mobile) are for layout and text only.
- Web pages must work at 1280 and 390 pixels wide. Check both sets of screenshots.
- Give icon-only buttons an accessible name.

## walk.mjs

```js
export default async function walk({ page, reached, size }) {
  await page.getByRole("button", { name: "SO-1042" }).click();
  await reached("order");
}
```

`page` is a [Playwright page](https://playwright.dev/docs/api/class-page), already on the start page. `reached(id)` waits for that page and takes its screenshot. The walk must reach every page. Web prototypes are walked twice, with `size` set to `desktop` and then `phone`; branch on it if the phone layout differs. To assert something, wait for it: `await page.getByText("Refunded").waitFor()`. Playwright's `expect` is not available. To look at a moment between pages, such as an open dialog, take your own picture there: `await page.screenshot({ path: "/tmp/dialog.png" })`.

## What check does

1. **Components**, from the design system's real exports. Errors: unknown components, parts or props; imports from outside the system; raw elements or primitives that the system has a component for; clickable `div`s and ARIA roles that imitate one; local components named like a system component; type errors. A raw element the system has no component for is allowed once it is listed in `missing`, or inside a [new component](new-components.md), which has rules of its own.
2. **Browser**: builds the prototype, walks it, opens every page and state directly. Errors: script or console errors, unreached pages, sideways scrolling.

`check <id> --static` runs only step 1 and takes a second or two.

Limits. The checker proves that components exist and are used with valid props. It cannot prove design intent: something drawn from plain `div`s and utility classes only gives a `lookalike` warning when the classes resemble a card, badge, skeleton or spinner, and drawings made with inline styles are not recognised. JavaScript pages (`.jsx`) get no prop check. Screenshots still need your eyes.
