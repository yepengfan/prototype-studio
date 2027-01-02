# SwiftUI prototypes for the Mac

Needs a Mac with macOS 26 or newer and Xcode 26 or newer, no Apple account, no simulator. The app is built and walked on this Mac, **out of sight**: below the wallpaper, never in front, without the real pointer or keyboard. The user can keep working. Reviewing the pictures needs none of this.

```
.prototypes/<id>/
  prototype.json   what it is: shown on the card, drives the check
  Flow.swift       struct Flow: View, what the main window shows
  Windows.swift    only for Settings and further windows: struct Windows: Scene
  Menus.swift      only for commands in the menu bar: struct Menus: Commands
  Data.swift       demo data for all pages
  Pages/*.swift    the pages
  Components/      only for new components, one folder each
  Walk.swift       clicks through the flow like a user
  screens/         written by check, never by hand
.prototypes/systems/<system>/Setup.swift   wraps every page: tint, theme, demo models
```

Write only these. More Swift files are fine anywhere in the folder; pictures go into an `Assets.xcassets`. `prototype.json` is as for web, with `"platform": "swiftui-mac"` and without `params`. Add `howTo` lines to every page, see [writing-prototypes.md](writing-prototypes.md#prototypejson). Optional: `"locale": "zh-Hans_CN"` sets the language of system texts and dates; the default is `en_US`.

```json
"howTo": ["Click an event to see its details", { "text": "Press Command-N to add an event", "appOnly": true }]
```

`"appOnly": true` marks what does not work in the pictures: hovering, resizing, and everything the walk does not do itself, such as a shortcut it never presses. The page shows "Only in the app" beside it. On a Mac these lines matter most, because nobody can see a shortcut or a context menu.

Three more, all optional. Every size is that of the whole window with its title bar, in points:

```json
"window": "1000x700",
"sizes": ["1000x700", "1920x1080"],
"pages": [{ "id": "month", "title": "Month", "states": [{ "id": "empty", "title": "No events", "lightOnly": true }] }]
```

- `window`: how large the app opens with "Open the app". The default is 1200x760.
- `sizes`: up to four further windows for the pictures. 900x600 and 1440x900 are always taken. From 300x200 to 3840x2160; one larger than the display works, too. **Each adds a third to a half of the time and of the pictures**: the calendar example takes 45 seconds and 6 MB with the usual two, 14 seconds and 3 MB more with 1000x700, and 19 seconds and 3 MB more again with 1920x1080.
- `lightOnly`: this state is only taken in light, at every size. The default takes every state in every set, so use it for states where dark mode can show nothing new. It saves time only if the walk leaves the path out, too: put it into `if walk.look == "light" { ... }`. The review page marks such a state with "Light only".

## Design it for a Mac

Do not stretch an iPhone screen. Use `NavigationSplitView` with a sidebar, `.toolbar`, `Table`, `.searchable`, `.inspector`, `.contextMenu`, `Form` with `.formStyle(.grouped)`, menus and shortcuts. Every page must work at 900 x 600 and at 1440 x 900: let the main area grow, and give side columns a fixed or limited width.

- Mark the outermost view of every page with `.prototypePage("month")`, the id from `prototype.json`. A sheet, a window or Settings can be a page of its own, or a state of the page that opened it. Popovers, alerts and menus are states.
- Share changing data with one `@Observable` class. With more than one window, use one shared instance (`static let shared`): each window is its own view tree.
- Use real controls with a text or an `.accessibilityLabel`. An icon alone still needs one: `Button("Add event", systemImage: "plus")`.
- For a state that is hard to reach, read `Prototype.state`; the walk sets it with `restart(state: "empty")`.
- Fix all dates: `Date.now` makes every picture different. Animations are off during the walk.
- Use nothing that makes macOS ask for a permission: network, printers, notifications, location, calendar, contacts, camera, the user's own folders. Show invented content instead. The check names such code, and a walk is fenced off from all of it: a component that tries by itself shows its failed look, and macOS asks nobody.
- Use system colours and materials, so dark mode works.
- Leave out what a Mac app does not have: Live Activities, the Dynamic Island, widgets of the Lock Screen, and views made for them. They build for the Mac like any other view. `find` moves one to "Cannot be used" when the project's code uses it for nothing else, and remarks on a name such as `LockScreenCard`; the others are yours to notice. Look at the name, the folder and where the project uses it, and do not offer it to the user for a Mac prototype.
- Give a `List` or `Table` a `selection` if its rows are to be clicked.
- Give every `TextEditor` an `.accessibilityLabel`: it has no placeholder to be found by.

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

## Commands in the menu bar

They go into `Menus.swift`, which needs no `Windows.swift`:

```swift
struct Menus: Commands {
    private var planner: Planner { .shared }

    var body: some Commands {
        CommandGroup(replacing: .newItem) { Button("New Event") { planner.editing = true }.keyboardShortcut("n") }
        CommandMenu("Event") {
            Button("Move to Next Day") { planner.moveSelected() }.disabled(planner.selected == nil)
            Toggle("Show Weekends", isOn: Bindable(planner).weekends)
        }
    }
}
```

They belong to the app and not to a window, so they share its data through one instance (`static let shared`). The walk chooses one with `walk.command("Move to Next Day")` or by its shortcut. SwiftUI already has File > New Window on ⌘N. The example replaces it; with `after: .newItem` both stay, and yours needs another key. The menu bar itself is never opened, because it belongs to the app in front, so there is no picture of it: say in `howTo` which commands there are.

## Walk.swift

The reviewer sees the pictures of the walk and can click **exactly what the walk clicked**. So click every control that matters. The same steps run four times: small and large window, light and dark. Every further size adds two.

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
| `doubleClick("Team lunch")` | Double-click a row, a control or anything else with a name |
| `drag("Team lunch", to: "Archive")` | Drag something onto something else. See [Dragging](#dragging) |
| `drag("Team lunch", by: CGSize(width: 0, height: 22))` | Drag it by a distance in points: right and down, or with minus left and up |
| `distance(from: "Tue", to: "Wed")` | How far apart two things are, for `drag(_:by:)` |
| `menu("Options")` | Click a button or picker that opens a menu. Then `click` an item, or `closeMenu()` |
| `rightClick("Team lunch")` | Open the context menu. Then `click` an item, or `closeMenu()` |
| `shortcut("n")` | Command-N. Others: `shortcut("f", [.command, .shift])`, `shortcut(.escape, [])`. Also single keys: `shortcut(.return, [])`, `shortcut(.downArrow, [])`. A key no button or menu item has goes to what has the focus, so click the list or view first. Only Command-? and the Clear key of a menu item do not work |
| `command("Move to Next Day")` | Choose a command of `Menus.swift` by its name, or with its menu: `command("Event > Move to Next Day")`. Not the standard ones of macOS, such as Copy or Quit |
| `type("text", into: "Title")` | Click the field and type. `replacing: true` empties it first, `submit: true` presses Return |
| `scroll(.down)` | Show what is further down. `in: "text"` picks the area around that text. Nothing happens in a window where everything fits |
| `scroll(to: "text")` | Seldom needed: `click` and `see` scroll by themselves |
| `see("text")`, `gone("text")` | Wait for a text to appear or disappear. Use one after a click that changes the same page |
| `restart()`, `restart(state: "id")` | Start again from the first page |
| `walk.look` | `"light"` or `"dark"`: for the paths of `lightOnly` states |
| `walk.set` | The look and the size: `"light-small"`, `"dark-small"`, `"light-large"`, `"dark-large"`, and for a further size `"light-1000x700"`, if one really needs other steps |

- For a check of your own, write `try walk.see("3 events")` or `try walk.gone("Team lunch")`. The walk is no test, so `XCTAssert` and `#expect` are refused. `assert` and thrown errors fail the check, but cannot look at the app: `Walk.swift` also runs once without it, to find the restarts.
- Prefer several short paths with `restart()` to one long one. Each is a start of its own, and several run at once.
- Do not name controls only one window size shows without looking at `walk.set`.
- When a control is not found, the error lists the controls on the screen. When a name fits several, use a longer text or an `.accessibilityIdentifier`.

### Dragging

```swift
// One day on, at the same time: the day columns are wider in the large window.
try walk.drag("Pottery class", by: walk.distance(from: "Tue 13", to: "Wed 14"))
try walk.see("Pottery class, Wed 14 10:00")

// 15 minutes later, with a picture while the button is still down.
let hour = try walk.distance(from: "9:00", to: "10:00").height
try walk.drag("Pottery class", by: CGSize(width: 0, height: hour / 4)) {
    try walk.state("week", "moving")
}
try walk.see("Pottery class, Wed 14 10:15")
```

- What is dragged needs a name: a text, an `.accessibilityLabel` or an identifier. It need not be a control. For a drawn block such as an event, use `.accessibilityElement(children: .ignore)` and a label that also says where it is now, so that `see` can check the result.
- The pointer goes from the middle of the one to the middle of the other, through points in between, and rests there before it lets go. `to:` therefore changes both directions; to change only the day or only the time, use `by:`.
- **Every window size needs its own distance.** Name the target with `to:`, or measure with `distance(from:to:)` between two things that move with the layout, such as two day headings or two hour labels. Write a number of points only where the layout has the same fixed size in both.
- In braces, with the button still down, only `page`, `state`, `see`, `gone` and `distance` work.
- `hold: 0.6` waits before moving, for a drag that begins with a long press.
- A drag that changes nothing is an error. So is one that ends outside the window, or needs two things that do not show at the same time.
- **Only what the prototype drags itself works in a walk:** `DragGesture`, also inside a `ScrollView`, on a button or after a long press. `.draggable`, `.onDrag`, `.onMove` in a list and AppKit's drag sessions are carried out by macOS with the real pointer. The walk stops there and says so. Do not replace them with a `DragGesture` just for the walk: end the path one step earlier, and tell the user to try it with "Open the app".

**A walk cannot** hover, resize, move a slider, play sound or video, or use anything that belongs to macOS: open and save panels, printing, sharing, links to other apps, full screen, the standard commands of the menu bar. It stops with an error that says which. End the path one step earlier, and tell the user they can try it with "Open the app".

## Checking

```sh
check <id> --static    # compiler, icons, project components
check <id> --light     # plus the walk in light mode, small window: use this while you work
check <id>             # all four sets. Only this puts it in the collection
```

The first build takes longest; allow 10 minutes for the command. Errors: compiler errors with file and line; symbols, colours and images that do not exist; components newer than macOS 26; project components the user did not choose; pages and states the walk never recorded; clicks on something that is not a real control; drags that change nothing; dark mode that stays light.

**Open the pictures it lists.** At the small size: cut-off titles, crowded toolbars, columns too narrow for their text. At the large size: stretched forms, empty halves. In dark mode: fixed colours.

"This macOS (...) lacks something that Mac prototypes need" means that a method the walk depends on is missing. No pictures are made then, so none can be wrong. It is not a fault of the prototype: tell the user, and that iPhone, web and mobile still work.

## Open the app

The user can open the real app to hover, type, resize and drag freely, with the button "Open the app" on the review page or by asking you: `open <id>`. It brings a window to the front, so **run it only when the user asks**, never to check your own work. It opens the version in the pictures. If that build is gone and the files have changed since, it says so: run `check` first. Opened twice, the same app comes to the front.

## What the pictures do not prove

- A popover that reaches over the edge of the window shows whole. macOS opens it where the display has room, so on a small display it can lie inside the window instead. All pictures of that set then get the room around the window, so that it stays in its place.
- Menus are drawings of the real items: order, text, ticks and shortcuts are right, the exact look is not.
- The app only pretends to be the active one. How it looks while another app is in front is not shown.
- The walk uses methods Apple does not document. A new macOS can break them; the check at the start of every walk notices.
- Tested with macOS 26.7 and Xcode 26.6, and macOS 27.3 and Xcode 27.3.

## The project's own components

As for iPhone: `public` views in a local Swift package, see [swiftui.md](swiftui.md#the-projects-own-components). Run `find --platform swiftui-mac`. A package that names only iOS in its `Package.swift` often builds for the Mac too, so it is tried. One that needs UIKit cannot, and the command says so.

## Storage

Build files of the last three prototypes, and the apps kept for "Open the app", outside the project. `storage` shows the space, `storage --clean` removes those of this project. With `--shared` it reaches other projects, see [swiftui.md](swiftui.md#storage).
