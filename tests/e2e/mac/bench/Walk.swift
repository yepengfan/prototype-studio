import SwiftUI

nonisolated func walk(_ walk: Walk) throws {
    try walk.page("tools")
    try walk.click("Empty the shelf")
    try walk.see("Empty the shelf?")
    try walk.state("tools", "alert")
    try walk.click("Empty")
    try walk.see("Shelf emptied")
    try walk.click("Choose a colour")
    try walk.click("Moss")
    try walk.see("Moss chosen")

    try walk.restart()
    try walk.menu("Arrange")
    try walk.click("By size")
    try walk.see("Large first")
    try walk.state("tools", "menu")
    try walk.click("Large first")
    try walk.see("Large first")
    try walk.menu("Arrange")
    try walk.closeMenu()
    try walk.gone("By name")
    try walk.menu("Wood")
    try walk.click("Elm")
    try walk.see("Elm")
    try walk.click("Increase")
    try walk.see("Amount 3")
    try walk.click("Decrease Amount")
    try walk.see("Amount 2")
    try walk.click("More")
    try walk.see("Hidden before")

    // A row of a sidebar, and rows of a long table that do not exist until they are near.
    try walk.restart()
    try walk.click("Stock")
    try walk.page("stock")
    try walk.click("Board 3, Shelf 3")
    try walk.see("Chosen: 3")
    try walk.click("Board 150")
    try walk.see("Chosen: 150")
    try walk.scroll(.up)
    try walk.scroll(to: "Board 199")
    // The header sorts, and the first row must not stay under it.
    try walk.click("Place")
    try walk.see("By shelf")
    try walk.scroll(to: "Board 9, Shelf 0")
    try walk.click("Board 9, Shelf 0")
    try walk.see("Chosen: 9")
    // The header of a wide column is clicked where it shows.
    try walk.click("Origin")
    try walk.see("By mill")
    // This one is out of sight in a small window, so the table scrolls sideways first.
    try walk.click("Wood")
    try walk.see("By wood")

    try walk.restart()
    try walk.click("place-Notes")
    try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true)
    try walk.see("Saved New name")
    try walk.type("Second line", into: "Note", replacing: true)
    try walk.gone("First line")
    // The first click after writing: macOS 26 lost it while the walk clicked into the text.
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used")
    try walk.shortcut("k")
    try walk.see("Reached")

    // Rows and other things take a double click. A list that has the focus takes keys, as from a keyboard.
    try walk.restart()
    try walk.click("Notes")
    try walk.click("Sketch")
    try walk.shortcut(.downArrow, [])
    try walk.see("Cut list")
    try walk.shortcut(.return, [])
    try walk.see("Opened Cut list")
    try walk.shortcut(.escape, [])
    try walk.see("Left the list")
    try walk.doubleClick("Bill")
    try walk.see("Opened Bill")
    try walk.doubleClick("Stamp")
    try walk.see("Stamped")
    try walk.restart()
    try walk.click("Notes")
    try walk.click("Go to the list")
    try walk.shortcut(.downArrow, [])
    try walk.gone("No paper")
    try walk.page("notes")

    // Menu items, with every way to combine Shift, Option and Control, and keys only a full keyboard has.
    try walk.restart()
    try walk.click("Notes")
    for (key, modifiers, name) in [("z", [.command, .shift], "Redo"), ("z", .command, "Undo"), ("o", [.command, .option], "Outline"), ("p", [.command, .option, .shift], "Plain paper"), ("k", [.control, .shift], "Knife"), ("+", .command, "Bigger"), ("G", [.command, .shift], "Grain"),
                                   ("`", .command, "Other side"), (.home, .command, "First sheet"), (.end, .command, "Last sheet"), (.pageUp, .command, "Sheet before"), (.pageDown, [], "Next sheet"), (.deleteForward, .command, "Take out")] as [(KeyEquivalent, EventModifiers, String)] {
        try walk.shortcut(key, modifiers)
        try walk.see("Last: \(name)")
    }

    // Dragging: one day on, whatever the size of the window, with the button still down in between.
    try walk.restart()
    try walk.click("Plan")
    try walk.page("plan")
    try walk.drag("Varnish the oak", by: walk.distance(from: "Tue 13", to: "Thu 15")) {
        try walk.see("Varnish the oak, Thu 15 10:00")
        try walk.state("plan", "moving")
        // Standing still for a while must not make it miss the end.
        Thread.sleep(forTimeInterval: 2)
    }
    try walk.see("Varnish the oak, Thu 15 10:00")
    try walk.state("plan", "moved")
    // Steps of 15 minutes. Ten points are not quite one, and snap to it.
    let hour = try walk.distance(from: "9:00", to: "10:00").height
    try walk.drag("Varnish", by: CGSize(width: 0, height: hour / 4))
    try walk.see("Varnish the oak, Thu 15 10:15")
    try walk.drag("Varnish", by: CGSize(width: 0, height: -hour))
    try walk.see("Varnish the oak, Thu 15 9:15")
    try walk.drag("Varnish", by: CGSize(width: 0, height: 10))
    try walk.see("Varnish the oak, Thu 15 9:30")
    // Onto something: an event takes the day and the time of another one.
    try walk.drag("Glue the frame", to: "Closing day")
    try walk.see("Glue the frame, Thu 15 8:30")
    // A drag that begins with a long press.
    try walk.drag("Knob", by: CGSize(width: 40, height: 0), hold: 0.6)
    try walk.see("Turned")
    // One that follows the mouse in a loop of its own.
    try walk.drag("Dial", by: CGSize(width: 24, height: 0))
    try walk.see("Dial at 24")
}
