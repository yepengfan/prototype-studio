import SwiftUI

/// Clicks through the flow like a user. The reviewer can click exactly what is clicked here.
nonisolated func walk(_ walk: Walk) throws {
    try walk.page("month")
    try walk.tap("Interviews")
    try walk.see("Leave time for notes")
    try walk.state("month", "event")
    try walk.tap("Close details")
    try walk.gone("Leave time for notes")
    try walk.tap("Week")
    try walk.page("week")
    try walk.tap("Month")
    try walk.page("month")

    try walk.restart()
    try walk.page("month")
    try walk.tap("Add event")
    try walk.page("editor")
    try walk.tap("Save")
    try walk.see("Enter a title.")
    try walk.state("editor", "error")
    try walk.type("Pottery class", into: "Event title")
    try walk.tap("All day")
    try walk.tap("Save")
    try walk.see("Pottery class")
    try walk.state("month", "added")

    try walk.restart()
    try walk.tap("Go to date")
    try walk.see("Today")
    try walk.state("month", "jump")
    try walk.tap("Today")

    try walk.restart()
    try walk.menu("event-lunch", right: true)
    try walk.state("month", "menu")
    try walk.tap("Move to next day")
    try walk.type("Rehearsal", into: "Search events")
    try walk.gone("Roadmap")
    try walk.state("month", "search")

    try walk.restart()
    try walk.tap("Totals")
    try walk.page("totals")

    try walk.restart()
    try walk.shortcut(",", .command, "Command-comma")
    try walk.page("settings")
    try walk.tap("Alerts")
    try walk.state("settings", "alerts")

    try walk.restart()
    try walk.menu("Options")
    try walk.tap("Show weekends")
    try walk.gone("Sat")

    try walk.restart()
    try walk.tap("Add event")
    try walk.page("editor")
    try walk.menu("Calendar")
    try walk.tap("Garden club")

    try walk.restart(state: "empty")
    try walk.state("month", "empty")
}
