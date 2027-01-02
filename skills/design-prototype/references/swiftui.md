# SwiftUI prototypes for iPhone

For the Mac, read [swiftui-mac.md](swiftui-mac.md) instead.

Needs a Mac with Xcode and its iOS simulator. No Apple account, no signing, and Xcode is never opened. The commands say so if something is missing. Reviewing needs neither.

```
.prototypes/<id>/
  prototype.json   what it is: shown on the card, drives the check
  Flow.swift       struct Flow: the first page and the navigation
  Data.swift       demo data for all pages
  Pages/*.swift    the pages
  Components/      only for new components, one folder each
  Walk.swift       taps through the flow like a user
  screens/         written by check, never by hand
.prototypes/systems/<system>/Setup.swift   wraps every page: tint, theme, demo models
```

Write only these. The skill makes the Xcode project itself, in `.prototypes/.cache`. More Swift files are fine anywhere in the folder; pictures go into an `Assets.xcassets`. `import SwiftUI`, Apple's frameworks and, with the project's own components, the package named in `components <system>`.

## prototype.json

As for web, with `"platform": "swiftui"`. Leave out `params`. Add `howTo` lines to every page, see [writing-prototypes.md](writing-prototypes.md#prototypejson). The pictures answer only to what the walk did, so mark every other line: `{ "text": "Clear the search field to see all plants", "appOnly": true }`. The page then says "Only in the app": the user can try it with [Open the app](#open-the-app). Scrolling further, dragging, typing something else and swiping are such lines. Optional: `"locale": "zh-Hans_CN"` sets the language of system texts such as Cancel, and of dates; the default is `en_US`. Write the prototype's own text in the user's language yourself.

Two more, both optional:

```json
"sizes": ["375x667"],
"pages": [{ "id": "orders", "title": "Orders", "states": [{ "id": "empty", "title": "No orders", "lightOnly": true }] }]
```

- `sizes`: up to four further iPhones, by the points of their screen. The usual one, 402x874, is always taken. `375x667` is the small iPhone SE, `440x956` the largest Pro Max; a size no iPhone has is an error that lists all there are. Each size is walked in light, dark and larger text, in a simulator of its own: **about two minutes and 3.5 GB more per size**. Ask the user before adding one.
- `lightOnly`: this state is only taken in light, at every size. The default takes every state in every look, so use it for states where dark mode and larger text can show nothing new. It saves time only if the walk leaves the path out, too: put it into `if walk.look == "light" { ... }`. The review page marks such a state with "Light only".

## Pages

```swift
struct OrdersPage: View {
    @Environment(Shop.self) private var shop

    var body: some View {
        List(shop.orders) { order in
            NavigationLink(order.title, value: order)
        }
        .navigationTitle("Orders")
        .prototypePage("orders")       // the id from prototype.json; every page needs it
    }
}
```

- Put `.prototypePage` on the outermost view of the page, inside the `NavigationStack`. Sheets, alerts and menus are states of the page below them, not pages. Put `.confirmationDialog` and `.popover` on the button that opens them: iOS draws them next to that view.
- Every page can be reached by tapping. For a state that is hard to reach, such as an empty list, read `Prototype.state`: `var orders = Prototype.state == "empty" ? [] : samples`. The walk sets it with `walk.restart(state: "empty")`.
- Share changing data with one `@Observable` class, created in `Flow` and passed with `.environment(...)`. Fix all dates; `Date.now` makes every screenshot different.
- Ask for no permission and no login: iOS would lay its own dialog over the page, and the check stops there.
- Animations are switched off during the walk. Do not wait for them, and do not load anything from the network.
- Use real controls. `components <system>` lists them, `components <system> List sheet buttonStyle` shows parameters and ready-made values. Icons are SF Symbols: `Image(systemName:)`.
- Use system colours and text styles (`.primary`, `Color(.systemBackground)`, `.font(.headline)`), so dark mode and larger text work. Do not give text a fixed height.

## Walk.swift

The reviewer sees the screenshots of the walk and can click **exactly what the walk tapped**. So tap every control that matters, and go back at the end of the main path. The same steps run three times: light, dark, and a larger text size. That one is Apple's accessibility size L, with body text of 33 instead of 17 points, so lay pages and components out for it.

```swift
import XCTest

@MainActor
func walk(_ walk: Walk) throws {
    try walk.page("orders")                          // the app starts on the first page
    try walk.tap("SO-1042")
    try walk.page("order")
    try walk.tap("Choose a date")
    try walk.state("order", "date")                  // an open sheet is a state
    try walk.tap("Done")
    try walk.type("Kim Lee", into: "Full name")
    try walk.tap("Save")
    try walk.see("Saved")
    try walk.back()

    try walk.restart(state: "empty")                 // a second path, from a fresh start
    try walk.state("orders", "empty")
}
```

| | |
|---|---|
| `page("id")` | Wait for the page and take its screenshot. Needed once for every page |
| `state("page", "state")` | Take the screenshot of a state. Needed once for every state in `prototype.json` |
| `tap("Save")` | Tap a control by its text, label or identifier. The start of the text is enough: `"Morning Flow"` finds a row that reads "Morning Flow, 45 min" |
| `tap(walk.app.buttons["x"].firstMatch)` | Tap any element from XCUITest |
| `back()` | The back button |
| `type("text", into: "Placeholder")` | Taps the field and types. `replacing: true` empties it first, `submit: true` presses Return |
| `swipe(.up)` | `.up` shows what is further down. Seldom needed: `tap` and `see` scroll down by themselves |
| `slide("Volume", to: 0.7)` | Move a slider |
| `drag("Oak", to: "Shelf")` | Drag something onto something else. Both need a text, label or identifier, not a control |
| `drag("Oak", by: CGSize(width: 0, height: 22))` | Drag it by a distance in points: right and down, or with minus left and up |
| `distance(from: "9:00", to: "10:00")` | How far apart two things are, for `drag(_:by:)`: larger text moves them apart |
| `see("text")`, `gone("text")` | Wait for a text to appear or disappear. Use one after a tap that changes the same page |
| `restart()`, `restart(state: "id")` | Start again from the first page |
| `other("Pick 10:30") { app in ... }` | Anything else; the text tells the reviewer what happens |
| `walk.look` | `"light"`, `"dark"` or `"large"`: for the paths of `lightOnly` states, or if a look really needs other steps |
| `walk.set` | The look and, for a further size, its name: `"dark"`, `"dark-375x667"` |

- For a check of your own, use XCTest: `XCTAssertEqual(walk.app.cells.count, 3, "three orders")`, or throw an error. Any failure fails the check, in every set; the walk goes on after a failed assertion, and stops at a thrown error. Swift Testing (`#expect`) is refused.
- When a page has several ways on, take the main one first, then `restart()` and take the other. Screens that look the same become one, on which both can be clicked.
- After `restart(state:)` record the state directly; `page(...)` is for the page as it normally opens.
- When a control is not found, the error lists the controls that are on the screen. Copy the name from there.
- **A field for several lines needs an `.accessibilityLabel`.** A `TextEditor` has no placeholder, and a `TextField(..., axis: .vertical)` stops saying its placeholder as soon as it has text. So write `TextEditor(text: $note).accessibilityLabel("Note")`. A `TextField` with one line is found by its placeholder, also when it is filled.
- When a name fits several controls, use a longer text, or give the view `.accessibilityIdentifier("delete-1042")` and tap that.
- `.draggable` and rows with `.onMove` begin with a long press, and so does a drag inside something that scrolls: `drag("Oak", to: "Shelf", hold: 0.6)`. A drag that changes nothing is an error. A picture during a drag exists only for the Mac.
- `drag` starts in the middle of a thing, so it cannot turn a dial or move one end of something. Move between two points of it with `other`, and check the result with `see`:

  ```swift
  try walk.other("Turn the dial to the right") { app in
      let dial = app.descendants(matching: .any)["Amount"].firstMatch
      let at = { (x: Double, y: Double) in dial.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)) }
      at(0.5, 0.06).press(forDuration: 0.1, thenDragTo: at(0.94, 0.5))
  }
  ```
- "Not a real control" means a tap gesture or a drawing. Use `Button`, `NavigationLink` or `Toggle`.

## Checking

```sh
check <id> --static    # builds with Xcode, no simulator: compiler, icons, project components. Seconds
check <id> --light     # plus the walk in light mode: about a minute
check <id>             # all three sets: two to three minutes. Only this puts it in the collection
```

Work with `--light`, then finish with the full check. **Allow 10 minutes for the command**, or run it in the background: the first one creates a simulator, and checks from other projects wait their turn. If your tool stops it halfway, just run it again. `find`, `confirm`, `components` and `handover --added` can build the project's package with Xcode, too, which matters if this Mac has rules for that; only the walk starts a simulator.

Errors: compiler errors with file and line; icons, colours and images that do not exist; project components the user did not choose; pages and states the walk never recorded; tapped elements that are not real controls; dark mode that stays light. `handmade` warnings point at gestures and drawings. Look at each one: a coloured shape as a background is fine, a drawn button is not. If the flow needs something Apple does not have, build it as a [new component](new-components.md): there, drawing is fine. A drawing that also claims to be a button for accessibility is not recognised.

A passing walk does not mean the screens look right. Open all of them, the larger text above all: cut-off or overlapping text, controls that cover each other, empty spaces where a picture should be.

## Open the app

The user can try the prototype by hand, with the button "Open the app" on the review page or by asking you: `open <id>`. It brings the simulator's window to the front, so **run it only when the user asks**, never to check your own work.

- It opens the version in the pictures, with animations on, and always on the usual iPhone (402x874), also when the prototype has further `sizes`. In a simulator of this size everything can be tried; how the others look is in the pictures.
- The first time makes a simulator for this, "design-prototype (skill) open", and takes half a minute to two minutes. Later it takes up to half a minute, or a few seconds while that simulator is still on. The page and the command say what they are doing. Allow 10 minutes for the command.
- Opened twice, the same app comes to the front as it was left. Another prototype takes its place: one is open at a time on this Mac, also between projects.
- It waits for no check and disturbs none, because checks have their own simulator. Only when the app in the pictures is gone from this Mac is it built again, and then not while the same prototype is being checked. If the files have changed since, it says so: run `check` first. Pictures from 0.3.4 or older have no app yet, so they need one more `check`, too.
- The simulator shuts down by itself: about a minute after the user closes its window or quits the app that shows it, or after an hour without use. While it is on it needs about 3 GB of memory.
- Simulators of others are not touched. Apple's apps for simulator windows, Device Hub in Xcode 27 and Simulator in Xcode 26, stop every simulator on the Mac when they are quit. So the skill opens a second copy that does not: of Device Hub with "stop simulators on quit" off, for that copy only, and of Simulator with a folder of its own that holds nothing but our simulator. **A Device Hub that somebody opened themselves still stops all simulators when they quit it**, ours and those of running tests; its menu also has "Quit and Keep Simulators Running". A Simulator app they opened does the same to all except ours.

## The project's own components

They must be `public`, with a `public init`, in a **local Swift package** inside the project. The package is built where it is; nothing is copied or changed. `find` lists what can be used and gives the reason for everything else. Widgets (`Widget`) are left out: the system draws them outside the app, so no page can hold one. Show the view inside it, if that is public.

To read the package, `find` builds it: usually half a minute, in a large project some minutes, later only what has changed. It leaves up to 1 GB of build files in `~/Library/Caches/design-prototype`, separately for iPhone and Mac, and says at the end how long it took and how much it keeps. It starts no simulator. What is inside `#if` counts only where it is built: iPhone or Mac. Where that depends on a condition of the project, the list names it.

Not supported: views in an app or extension target (it has its own `@main`), views that are not public, packages that depend on something that must be downloaded, packages with build plug-ins or macros. Tell the user which of these applies. Do not copy the component's code into the prototype, and do not change the project; use Apple's, or build a [new component](new-components.md).

- `components <system> PlantRow` shows its parameters and how to create the types they need. Make the values in `Data.swift`.
- "needs X in the environment": create it in `systems/<system>/Setup.swift`, with `.environment(...)`. All prototypes of that system share this file. **Read its initialiser first.** One that asks for a permission, such as notifications, brings up a dialog of iOS, and the check stops there. One that loads from the network shows its failed look. Do not create such a model, and do not work around it: leave the component out and use another.
- "works without X in the environment": it is optional. Give it none.
- "X ... is not public": a prototype cannot give it. Use another component, or tell the user that the project would have to make it public.
- A component that uses the network, the calendar or a login by itself will show its empty or failed look. Prefer one that takes its data as parameters.

## Storage

One simulator, called "design-prototype (skill)", and the build files of the last three prototypes: together about 5 GB, outside the project. Most of it is what Apple puts into every simulator that has been used. A further size adds a simulator called "design-prototype (skill) 375x667", and the first "Open the app" one called "design-prototype (skill) open": about 1 GB at first, up to 4 GB with use. The apps of the last ten checked prototypes are kept for it, about a megabyte each. `storage` shows the space, and what of it is shared.

- `storage --clean` removes the build files and kept apps of this project, nothing else. The next `find` or `check` builds them again.
- `storage --clean --shared` also removes what all projects on this Mac share: the simulators, and the build files and kept apps of the other projects. Their next check makes them again, which takes minutes, and "Open the app" there can need a new check first. **Show the user what `storage` lists and do this only when they say so.** A simulator in which a prototype is open right now stays.

The skill only uses, changes and deletes simulators it made itself. It leaves a mark in each, `design-prototype.json` in the simulator's own folder. If one has the skill's name but no mark, `check` stops before it changes anything and says what to do. **That happens once after an update from 0.3.3 or older, which left no mark.** Ask the user whether that simulator is only the skill's. If so, `storage --adopt <its id>` hands it over; one that holds other apps is refused.

`PROTO_SIMULATOR_NAME` gives the simulator another name, for example to keep two projects apart. It is a name for the skill to make a simulator with, not a way to choose one the user has: use a name no simulator has yet.
