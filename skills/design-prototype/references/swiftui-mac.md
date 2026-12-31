# SwiftUI prototypes for the Mac

Needs a Mac with macOS 26 or newer and Xcode 26 or newer, no Apple account, no simulator. The app is built and walked on this Mac, **out of sight**: below the wallpaper, never in front, without the real pointer or keyboard. The user can keep working. Reviewing the pictures needs none of this.

```
.prototypes/<id>/
  prototype.json   what it is: shown on the card, drives the check
  Flow.swift       struct Flow: View, what the main window shows
  Windows.swift    only for Settings and further windows: struct Windows: Scene
  Data.swift       demo data for all pages
  Pages/*.swift    the pages
  Walk.swift       clicks through the flow like a user
  screens/         written by check, never by hand
.prototypes/systems/<system>/Setup.swift   wraps every page: tint, theme, demo models
```

Write only these. More Swift files are fine anywhere in the folder; pictures go into an `Assets.xcassets`. `prototype.json` is as for web, with `"platform": "swiftui-mac"` and without `params`. Add `howTo` lines to every page, see [writing-prototypes.md](writing-prototypes.md#prototypejson). Optional: `"locale": "zh-Hans_CN"` sets the language of system texts and dates; the default is `en_US`.

```json
"howTo": ["Click an event to see its details", { "text": "Press Command-N to add an event", "appOnly": true }]
```

`"appOnly": true` marks what does not work in the pictures: hovering, resizing, and everything the walk does not do itself, such as a shortcut it never presses. The page shows "Only in the app" beside it. On a Mac these lines matter most, because nobody can see a shortcut or a context menu.

## Design it for a Mac

Do not stretch an iPhone screen. Use `NavigationSplitView` with a sidebar, `.toolbar`, `Table`, `.searchable`, `.inspector`, `.contextMenu`, `Form` with `.formStyle(.grouped)`, menus and shortcuts. Every page must work at 900 x 600 and at 1440 x 900: let the main area grow, and give side columns a fixed or limited width.

- Mark the outermost view of every page with `.prototypePage("month")`, the id from `prototype.json`. A sheet, a window or Settings can be a page of its own, or a state of the page that opened it. Popovers, alerts and menus are states.
- Share changing data with one `@Observable` class. With more than one window, use one shared instance (`static let shared`): each window is its own view tree.
- Use real controls with a text or an `.accessibilityLabel`. An icon alone still needs one: `Button("Add event", systemImage: "plus")`.
- For a state that is hard to reach, read `Prototype.state`; the walk sets it with `restart(state: "empty")`.
- Fix all dates: `Date.now` makes every picture different. Animations are off during the walk.
- Use nothing that makes macOS ask for a permission: network, printers, notifications, location, calendar, contacts, camera, the user's own folders. Show invented content instead. The check names such code, and a walk is fenced off from all of it: a component that tries by itself shows its failed look, and macOS asks nobody.
- Use system colours and materials, so dark mode works.
- Give a `List` or `Table` a `selection` if its rows are to be clicked.

## Settings and further windows

`Flow` is the content of the main window. Everything else goes into `Windows.swift`, wrapped in `Setup`, with the shared data passed again:

```swift
struct Windows: Scene {
    var body: some Scene {
        Window("Totals", id: "totals") { Setup { TotalsPage() }.environment(Planner.shared) }
            .windowResizability(.contentSize)
        Settings { Setup { SettingsPage() }.environment(Planner.shared) }
    }
}
```

Open them as in any app: `@Environment(\.openWindow)`, and `walk.shortcut(",")` for Settings.

## Walk.swift

The reviewer sees the pictures of the walk and can click **exactly what the walk clicked**. So click every control that matters. The same steps run four times: small and large window, light and dark.

```swift
import SwiftUI

nonisolated func walk(_ walk: Walk) throws {
    try walk.page("month")                           // the app starts on the first page
    try walk.click("Add event")
    try walk.page("editor")                          // a sheet, here a page of its own
    try walk.type("Pottery class", into: "Event title")
    try walk.click("Save")
    try walk.see("Pottery class")
    try walk.state("month", "added")

    try walk.restart()                               // a second path, from a fresh start
    try walk.rightClick("Team lunch")
    try walk.state("month", "menu")
    try walk.click("Move to next day")

    try walk.restart(state: "empty")
    try walk.state("month", "empty")
}
```

| | |
|---|---|
| `page("id")` | Wait for the page and record its picture. Needed once for every page |
| `state("page", "state")` | Record the picture of a state. Needed once for every state in `prototype.json` |
| `click("Save")` | Click a control, a row of a list or table, or the header of a sortable column, by its text, label or identifier. The start of the text is enough |
| `menu("Options")` | Click a button or picker that opens a menu. Then `click` an item, or `closeMenu()` |
| `rightClick("Team lunch")` | Open the context menu. Then `click` an item, or `closeMenu()` |
| `shortcut("n")` | Command-N. Others: `shortcut("f", [.command, .shift])`, `shortcut(.escape, [])` |
| `type("text", into: "Title")` | Click the field and type. `replacing: true` empties it first, `submit: true` presses Return |
| `scroll(.down)` | Show what is further down. `in: "text"` picks the area around that text. Nothing happens in a window where everything fits |
| `scroll(to: "text")` | Seldom needed: `click` and `see` scroll by themselves |
| `see("text")`, `gone("text")` | Wait for a text to appear or disappear. Use one after a click that changes the same page |
| `restart()`, `restart(state: "id")` | Start again from the first page |
| `walk.set` | `"light-small"`, `"dark-small"`, `"light-large"` or `"dark-large"`, if one really needs other steps |

- For a check of your own, write `try walk.see("3 events")` or `try walk.gone("Team lunch")`. The walk is no test, so `XCTAssert` and `#expect` are refused. `assert` and thrown errors fail the check, but cannot look at the app: `Walk.swift` also runs once without it, to find the restarts.
- Prefer several short paths with `restart()` to one long one. Each is a start of its own, and several run at once.
- Do not name controls only one window size shows without looking at `walk.set`.
- When a control is not found, the error lists the controls on the screen. When a name fits several, use a longer text or an `.accessibilityIdentifier`.

**A walk cannot** drag, hover, resize, move a slider, play sound or video, or use anything that belongs to macOS: open and save panels, printing, sharing, links to other apps, full screen, the menu bar. It stops with an error that says which. End the path one step earlier, and tell the user they can try it with "Open the app".

## Checking

```sh
check <id> --static    # compiler, icons, project components
check <id> --light     # plus the walk in light mode, small window: use this while you work
check <id>             # all four sets. Only this puts it in the collection
```

The first build takes longest; allow 10 minutes for the command. Errors: compiler errors with file and line; symbols, colours and images that do not exist; components newer than macOS 26; project components the user did not choose; pages and states the walk never recorded; clicks on something that is not a real control; dark mode that stays light.

**Open the pictures it lists.** At the small size: cut-off titles, crowded toolbars, columns too narrow for their text. At the large size: stretched forms, empty halves. In dark mode: fixed colours.

"This macOS (...) lacks something that Mac prototypes need" means that a method the walk depends on is missing. No pictures are made then, so none can be wrong. It is not a fault of the prototype: tell the user, and that iPhone, web and mobile still work.

## Open the app

The user can open the real app to drag, hover, type and resize, with the button "Open the app" on the review page or by asking you: `open <id>`. It brings a window to the front, so **run it only when the user asks**, never to check your own work. It opens the version in the pictures. If that build is gone and the files have changed since, it says so: run `check` first. Opened twice, the same app comes to the front.

## What the pictures do not prove

- Menus are drawings of the real items: order, text, ticks and shortcuts are right, the exact look is not.
- The app only pretends to be the active one. How it looks while another app is in front is not shown.
- The walk uses methods Apple does not document. A new macOS can break them; the check at the start of every walk notices.
- Tested with macOS 26.7 and Xcode 26.6, and macOS 27.3 and Xcode 27.3.

## The project's own components

As for iPhone: `public` views in a local Swift package, see [swiftui.md](swiftui.md#the-projects-own-components). Run `find --platform swiftui-mac`. A package that names only iOS in its `Package.swift` often builds for the Mac too, so it is tried. One that needs UIKit cannot, and the command says so.

## Storage

Build files of the last three prototypes, and the apps kept for "Open the app", outside the project. `storage` shows the space, `storage --clean` removes them.
