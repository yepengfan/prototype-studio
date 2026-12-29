# Design systems

A design system is a folder, `.prototypes/systems/<id>/`, holding `system.json` and `setup.tsx`. The commands create both; edit them when a system needs more.

| Command | Platform | Source of truth |
|---|---|---|
| `add-system shadcn` | web | All shadcn/ui components, added by the official CLI (Base UI variant, Tailwind 4) |
| `add-system paper` | mobile | `react-native-paper`, rendered with `react-native-web` |
| `add-system project --platform web --dir src/components` | web or mobile | The project's own files, read in place and never copied |
| `add-system npm --platform web --package <name> [--with <peer> ...]` | web or mobile | The package's type declarations |

Public systems are installed into `.prototypes/node_modules`, not into the project.

## The project's own components

- Install the project's dependencies first. Its components run on its own React (18 or newer).
- Repeat `--dir` for several folders. Name the folder of reusable components, not the whole app.
- The global stylesheet is found automatically in the usual places. If the preview looks unstyled, pass `--style <file>`.
- Path aliases come from `tsconfig.json` or `jsconfig.json`. If aliases exist only in the bundler config, add them to `paths` in `system.json`, relative to that file: `"paths": { "@/*": ["../../../src/*"] }`.
- Tailwind 3 and 4, CSS modules and PostCSS work. Sass works if `sass` is installed in the project.
- Components that need a provider (theme, router, translations): add it in `setup.tsx`. Components that fetch data or depend on a framework server will not work alone; choose the presentational ones.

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
- `setup`: module exporting `Provider`, wrapped around every page.

## Notes on specific systems

- **shadcn/ui** uses Base UI. Compose with `render={<Button />}`, not `asChild`. Show toasts with `toast.add({ title })` from `@/components/ui/toast`; the toaster is already mounted. Icons come from `lucide-react`. Localise `Calendar` with `locale` from `react-day-picker/locale`. Charts combine `ChartContainer` with `recharts` primitives.
- **React Native Paper**: read colours from `useTheme().colors`. Give each screen `backgroundColor: colors.background`. Icons are Material Design Icons names, such as `calendar-blank-outline`. Pass `accessibilityLabel` to `TextInput`; its visual label is not linked in the browser. Give `Switch` a `trackColor`, since the browser default is teal. `Caption`, `Headline`, `Paragraph`, `Subheading` and `Title` are Material 2 leftovers; use `Text variant="..."`.
