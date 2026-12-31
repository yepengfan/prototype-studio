import SwiftUI

nonisolated func walk(_ walk: Walk) throws {
    // Popovers on every side reach over the edge of the window.
    try walk.page("ledger")
    try walk.click("Filter")
    try walk.see("Filter by account")
    try walk.state("ledger", "side")
    try walk.click("Apply")
    try walk.see("Last: Filter by account")
    if walk.look == "light" {
        try walk.restart()
        try walk.click("Details")
        try walk.see("All details")
        try walk.state("ledger", "bottom")
    }
    try walk.restart()
    try walk.click("Share out")
    try walk.see("Share the cost")
    try walk.state("ledger", "right")

    // Commands of Menus.swift, by name, with their menu, and by shortcut.
    try walk.restart()
    try walk.command("Mark as Paid")
    try walk.see("Last: paid")
    try walk.command("Export > As Table")
    try walk.see("Last: table")
    try walk.command("Show Totals")
    try walk.see("Total 42")
    try walk.shortcut("e")
    try walk.see("Made by command")
    try walk.state("ledger", "made")
}
