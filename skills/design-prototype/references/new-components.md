# New components

For every platform. When neither the project nor its design system has a component that the flow needs, build it inside the prototype, as a component the project can take over. The user sees it marked "New component", and approves it together with the prototype. Then you propose it to the project.

## When

Choose in this order:

1. the project's own components
2. Apple's, or the public library the user chose
3. a new component

Do not build what exists with another look, or what two existing components side by side can do. If something is deliberately left out, or a simpler solution is fine, it is no new component: put it under `missing` and say what you did instead.

Run `components <system>` first. It also lists the new components of other prototypes that are not in the project yet. If one of them fits, **copy its folder unchanged** and declare it under the same name: an unchanged copy is the same component, and the project gets it once. Change it only if the user asks for that here. If you need something else, give it another name. `check` warns when two prototypes have different components under one name.

## Declare it

In `prototype.json`:

```json
"components": [
  {
    "name": "WeekGrid",
    "title": "Week time grid",
    "why": "The week page shows when events begin, how long they take and which overlap. Apple has no view with a time scale.",
    "closest": null,
    "howTo": ["Click an event to open it", "Drag an event to another time or day"]
  }
]
```

- `name`: the component's name in code. `title`: what the user calls it.
- `why`: what the flow needs and the existing ones cannot do. The user reads this, so write it in their language and without code.
- `closest`: the existing component that comes nearest, by its name, or `null`. If two are equally near, name one here and the other in `why`.
- `howTo`: one to three lines on how to use it, as for a page. A picture does not show that something can be dragged. For SwiftUI, mark what only works in the app with `"appOnly": true`: the samples are pictures.

## Build it

One folder per component, and nothing else in it. Without the samples, this folder is what goes to the project.

| | Web and mobile | SwiftUI |
|---|---|---|
| The component | `components/WeekGrid/WeekGrid.tsx`, `export function WeekGrid` | `Components/WeekGrid/WeekGrid.swift`, `struct WeekGrid: View` |
| Its samples | `components/WeekGrid/WeekGrid.samples.tsx`, the default export | `Components/WeekGrid/WeekGridSamples.swift`, `struct WeekGridSamples: View` |
| More files, such as styles and types | in the same folder | in the same folder |

What `check` demands of it:

- **Data from outside.** It takes what it shows, and what happens on a click, as parameters. It may use nothing else of the prototype: not its data, not its pages, not `@prototype/runtime` or `Prototype.state`. It may use the design system and other new components. The other way round is fine: pages may use types and helpers from its folder.
- **The design system's look.** Its colours and its type, never fixed ones, so that it works in dark mode and with larger text. On the web, a text size is a variable of the design system, or in `rem` or `em`. A colour that belongs to the data, such as that of a calendar, is a parameter.
- **Real controls.** Whatever can be clicked is a button or another control with a name. Where no control fits, give it a role, a name and a way without the gesture: on the web `role`, `aria-label`, `tabIndex` and keys; in SwiftUI `.accessibilityAddTraits`, `.accessibilityLabel`, and `.accessibilityAction(named:)` or `.accessibilityAdjustableAction` for a drag.
- **Built from what exists.** If the design system has a button, the buttons in it are that one.

What `check` cannot see, and you have to look at:

- It works for other data than this flow has: none, one, very many, overlapping, a long text, another language.
- Its spacing and corners are those of the design system. On mobile, its text sizes too.
- It has a sensible size in a narrow and a wide place, and nothing jumps when a text gets longer.
- Its parameters are named as the project names things, and only as many as needed.
- No text in it belongs to this one prototype.

In **SwiftUI**, mark it on every page that uses it, so that the walk can tell where it shows. The mark stays out of the component's folder:

```swift
WeekGrid(days: days, items: items, onOpen: open).newComponent("WeekGrid")
```

On web and mobile this is found without a mark.

## Its samples

One flow does not show everything a component must handle. The samples do: on one sheet, below each other, each with a title. At least two; usually it takes three to five: as it usually is, empty, full, at its limits, with a long text, turned off.

```tsx
import { Sample } from "@prototype/runtime";
import { QuantityStepper } from "./QuantityStepper";

export default function QuantityStepperSamples() {
  return (
    <>
      <Sample title="Usual"><QuantityStepper label="Soap" value={2} onChange={() => {}} /></Sample>
      <Sample title="At its limit"><QuantityStepper label="Soap" value={8} max={8} note="The box is full" onChange={() => {}} /></Sample>
    </>
  );
}
```

```swift
struct WeekGridSamples: View {
    var body: some View {
        Sample("Empty") { WeekGrid(days: week, items: [], onOpen: { _ in }) }
        Sample("Overlapping") { WeekGrid(days: week, items: overlapping, onOpen: { _ in }) }
    }
}
```

The samples bring invented data of their own and take no parameters. `check` takes the sheet in every look and size of the pages, as high as its content, and prints the picture with the others. Look at it. What scrolls shows all of its content; give it a height (`.frame(height: 400)`) if that is too much.

This adds little to a check, per component: less than half a second on the web, about a second on the Mac, and about 20 seconds on the iPhone, which starts the app once more in each look.

## What the user sees

Each new component has a tab of its own beside the pages, with the mark "New component": why it is needed, the closest existing one, how to use it, the pages that show it, and the samples. A page that uses one says so in a line with a link to it. The user can comment on it and ask about it as about a page. A comment on it sets the prototype to "Needs changes" like any other.

There is no approval for a single component. The approval of the prototype covers them, and the page says before the click that you will then propose them to the project.

## After the approval

`wait` and `reviews` tell you when there is something to hand over. Then run:

```sh
handover <id>
```

It works only for a prototype that is approved and unchanged since, and prints per component: its files and parameters, the samples, the pictures the user approved, where it is used, what the user said about it and what was answered, and where the project keeps its components if the skill knows it. It writes nothing to the project.

**This is the one exception to "never change business code for a prototype", and it is exactly this wide:** you may add the components that `handover` prints to the project, with what they need to work where the project keeps its components: an export, a translation, a preview or story, tests. You may not put them on a page of the product, and change no other component.

1. Follow the project: its instructions for agents, names, folders, styles, tests and checks. Rewrite what does not fit. What the user approved is how it looks and behaves; that stays. Compare yours with the pictures of the samples, in a preview or a story if the project has them.
2. Leave the prototype as it is, or its approval is gone.
3. Propose the change in the project's usual way, normally a pull request of its own. If you find no such habit, ask the user how they want it. Never merge it yourself.
4. Record each one, as soon as its code is in the project's folder. Put the files that this changes, which it prints, into the same pull request. If the project has its prototypes in the repository, the prototype and its review belong there, too:

```sh
handover <id> --added WeekGrid                                # found by its name
handover <id> --added WeekGrid --as WeekTimeline --file Sources/UI/WeekTimeline.swift
```

Nothing is guessed from a name: a component counts as added only when you record it. The command looks whether the code is really there and the package builds with it (in SwiftUI with Xcode), says which parameters changed on the way, and allows prototypes to use it. The approval was the user's yes, so do not run `confirm` for it.

The page then says what this computer knows: that it was added on a branch but is not in the main one yet, and "In the project" only once it is on the main branch. If the pull request is refused, it says that the component is not in the project. Do not propose it again unless the user asks.

SwiftUI: inside the project's package it does not import that package any more. Prototypes can use the project's component only if it is `public` in a local Swift package. Put it there if the project has one and keeps its components there. In an app target it is in the project, too, but prototypes cannot use it.

The approved prototype keeps its own copy and its approval. The next prototype finds the component with `components <system>` and uses it like any other. When an old prototype with its own copy changes anyway, replace the copy with the project's component and remove it from `components`.
