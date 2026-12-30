import SwiftUI

/// Clicks through the flow like a user. The reviewer can click exactly what is clicked here.
nonisolated func walk(_ walk: Walk) throws {
    try walk.page("month")
    try walk.click("Interviews")
    try walk.see("Leave time for notes")
    try walk.state("month", "event")
    try walk.click("Close details")
    try walk.gone("Leave time for notes")
    try walk.click("Week")
    try walk.page("week")
    try walk.scroll(.down)
    try walk.state("week", "evening")
    try walk.click("Month")
    try walk.page("month")

    try walk.restart()
    try walk.page("month")
    try walk.click("Add event")
    try walk.page("editor")
    try walk.click("Save")
    try walk.see("Enter a title.")
    try walk.state("editor", "error")
    try walk.type("Pottery class", into: "Event title")
    try walk.click("All day")
    try walk.click("Save")
    try walk.see("Pottery class")
    try walk.state("month", "added")

    try walk.restart()
    try walk.click("Go to date")
    try walk.see("Today")
    try walk.state("month", "jump")
    try walk.click("Today")

    try walk.restart()
    try walk.rightClick("event-lunch")
    try walk.state("month", "menu")
    try walk.click("Move to next day")
    try walk.type("Rehearsal", into: "Search events")
    try walk.gone("Roadmap")
    try walk.state("month", "search")

    try walk.restart()
    try walk.click("Totals")
    try walk.page("totals")

    try walk.restart()
    try walk.shortcut(",")
    try walk.page("settings")
    try walk.click("Alerts")
    try walk.state("settings", "alerts")

    try walk.restart()
    try walk.menu("Options")
    try walk.click("Show weekends")
    try walk.gone("Sat")

    try walk.restart()
    try walk.click("Add event")
    try walk.page("editor")
    try walk.menu("Calendar")
    try walk.click("Garden club")

    try walk.restart(state: "empty")
    try walk.state("month", "empty")
}
