# Design systems

A design system is a folder, `.prototypes/systems/<id>/`, holding `system.json` and a setup file (`setup.tsx`, or `Setup.swift` for SwiftUI). The commands create both; edit them when a system needs more.

| Command | Platform | Source of truth |
|---|---|---|
| `add-system shadcn` | web | All shadcn/ui components, added by the official CLI (Base UI variant, Tailwind 4) |
| `add-system paper` | mobile | `react-native-paper`, rendered with `react-native-web` |
| `add-system apple` | swiftui | Apple's components for iPhone, read from the installed Xcode |
| `add-system apple --platform swiftui-mac` | swiftui-mac | The same for the Mac; the system is called `apple-mac` |
| `find --platform web\|mobile\|swiftui\|swiftui-mac` | that platform | The project's own components, read in place and never copied |
| `add-system npm --platform web --package <name> [--with <peer> ...]` | web or mobile | The package's type declarations |

Public npm systems are installed into `.prototypes/node_modules`, not into the project.

## The project's own components

1. **Find.** `find --platform <platform>` looks for folders named `components`, `ui` or `design-system`, or for local Swift packages, and sets up a system called `project-<platform>`, such as `project-web`. One from version 0.4.0 or older keeps its name, often just `project`; use the name that `find` prints. Repeat `--dir <folder>` to name the folders yourself: those with reusable components, not the whole app. It prints what can be used with its parameters, and what cannot with the reason: not public, needs the app's data, network or login, needs a framework's server. Shapes, modifiers and views inside other views are only counted; `--all` names them, too.
2. **Confirm once.** Show the user this list and let them choose. `components project-web ActionButton` shows the parameters, also before the choice, so that you can explain the list; building with it is refused until then. `confirm project-web ActionButton Panel` or `confirm project-web --all` saves the choice in `.prototypes/systems/project-web/choice.json`; commit it. The check then refuses the others.
3. **Use** the project's own first. On SwiftUI, Apple's components fill the gaps. On web and mobile, the user can choose a public library for that: set it up, then `confirm project-web --library shadcn`. Its components are imported from `@library/...`, as `components project-web` shows. What neither has and the flow needs is a [new component](new-components.md).

The parameters are read from the source every time. After a change in the project, `find <system>`, `components <system>` and `check` report components that are new, which need the user's yes, and chosen ones that are gone. `confirm <system> NewOne` adds one, `--remove OldOne` takes one away, `--none` leaves all new ones out.

The reasons are found by reading the code, so they can be wrong. A component that needs something can still be chosen by name if the user wants it; one that is not public cannot. A project set up before version 0.2.0 keeps working without a choice: every component may be used until the user makes one.

**From iPhone to Mac.** A design system belongs to one platform. A Mac prototype cannot use `apple`: run `add-system apple --platform swiftui-mac`, which makes `apple-mac` with a `Setup.swift` of its own. Do not copy the iPhone's `Setup.swift` over as it is. UIKit does not exist on the Mac, so `UIColor`, `UIFont` and `Color(.systemBackground)` do not compile there: write a colour as `Color(red: 0.12, green: 0.42, blue: 0.29)`, or use what works on both, such as `Color.accentColor`, `.primary` and `.background`. The same goes for the pages.

For SwiftUI, see [swiftui.md](swiftui.md) and [swiftui-mac.md](swiftui-mac.md). For web and mobile:

- Install the project's dependencies first. Its components run on its own React (18 or newer).
- The global stylesheet is found automatically in the usual places. If the preview looks unstyled, pass `--style <file>` to the first `find`, or add it to `styles` in `system.json`.
- Path aliases come from `tsconfig.json` or `jsconfig.json`. If aliases exist only in the bundler config, add them to `paths` in `system.json`, relative to that file: `"paths": { "@/*": ["../../../src/*"] }`.
- Tailwind 3 and 4, CSS modules and PostCSS work. Sass works if `sass` is installed in the project.
- Components that need a provider (theme, router, translations): add it in `setup.tsx`. Components that fetch data or depend on a framework server will not work alone; choose the presentational ones.
- A library that needs Tailwind 4, such as shadcn/ui, cannot fill the gaps of a project on Tailwind 3.

## Another npm library

It must ship type declarations. Pass required peers with `--with`, for example:

```sh
add-system npm --platform web --package @mui/material --with @emotion/react --with @emotion/styled
```

Then open `system.json` and `setup.tsx`: add the library's stylesheet to `styles` if it has one, and its provider to `setup.tsx`.

## system.json

- `sources`: where components come from, `{ "dir": ... }` or `{ "package": ... }`. Defines what the checker accepts.
- `allow`: other imports a prototype may use, such as an icon package.
- `styles`: stylesheets loaded before the prototype.
- `paths`, `tsconfig`: import aliases.
- `setup`: module exporting `Provider`, wrapped around every page. For SwiftUI, a file with `struct Setup`.
- `library`: the public system that fills the gaps of the project's own.
- `name`: for the user. It comes from the package, never from the folder, so it is the same in every git worktree.
- `confirm`, `discovered`: written by `find`; leave them alone.

## Notes on specific systems

- **shadcn/ui** uses Base UI. Compose with `render={<Button />}`, not `asChild`. Show toasts with `toast.add({ title })` from `@/components/ui/toast`; the toaster is already mounted. Icons come from `lucide-react`. Localise `Calendar` with `locale` from `react-day-picker/locale`. Charts combine `ChartContainer` with `recharts` primitives.
- **React Native Paper**: read colours from `useTheme().colors`. Give each screen `backgroundColor: colors.background`. Icons are Material Design Icons names, such as `calendar-blank-outline`. Pass `accessibilityLabel` to `TextInput`; its visual label is not linked in the browser. Give `Switch` a `trackColor`, since the browser default is teal. `Caption`, `Headline`, `Paragraph`, `Subheading` and `Title` are Material 2 leftovers; use `Text variant="..."`.
