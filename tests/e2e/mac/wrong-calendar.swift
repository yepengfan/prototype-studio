import SwiftUI

/// Every part of this walk must fail. If one passes, the walk accepts what a user could not do.
nonisolated func walk(_ walk: Walk) throws {
    // The button leads somewhere else.
    try walk.click("Week")
    try walk.page("month")
    // An open sheet blocks the window behind it.
    try walk.restart()
    try walk.click("Add event")
    try walk.page("editor")
    try walk.click("Totals")
    // A plain text is not a control. ("Mon" would fit "Month": names may be shortened, as on iPhone.)
    try walk.restart()
    try walk.click("Wed")
    // Not there at all.
    try walk.restart()
    try walk.click("Export")
    // The menu has no such item.
    try walk.restart()
    try walk.menu("Options")
    try walk.click("Print")
    // A disabled control.
    try walk.restart(state: "locked")
    try walk.click("Add event")
    // An invisible layer lies over the events and takes the click.
    try walk.restart(state: "covered")
    try walk.click("Interviews")
    try walk.see("Leave time for notes")
    // The button works, but it does not close the sheet: there is no title yet.
    try walk.restart()
    try walk.click("Add event")
    try walk.click("Save")
    try walk.gone("Event title")
}
