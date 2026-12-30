import XCTest

/// Taps through the flow like a user, from the first page to the last. The
/// reviewer can click exactly what is tapped here, so use every control that matters.
@MainActor
func walk(_ walk: Walk) throws {
    // The main path: check a thirsty plant and log a watering.
    try walk.page("plants")
    try walk.tap("Monstera")
    try walk.page("plant")
    try walk.tap("Log watering")
    try walk.page("log")
    try walk.tap("Save")
    try walk.see("Enter how much water you gave.")
    try walk.state("log", "error")
    try walk.type("400", into: "Amount in ml")
    try walk.tap("Added fertiliser")
    try walk.tap("Save")
    try walk.see("Today")
    try walk.state("plant", "watered")
    try walk.back()
    try walk.page("plants")

    // The other way on from the plant. Its page looks the same as before, so
    // the reviewer can click both buttons there.
    try walk.restart()
    try walk.tap("Monstera")
    try walk.page("plant")
    try walk.tap("Remind me later")
    try walk.state("plant", "remind")
    try walk.tap("Tomorrow morning")
    try walk.see("We will remind you tomorrow morning.")

    // Searching without a match, from a fresh start.
    try walk.restart()
    try walk.type("Cactus", into: "Name or place")
    try walk.see("No Results")
    try walk.state("plants", "no-match")

    try walk.restart(state: "empty")
    try walk.state("plants", "empty")
}
