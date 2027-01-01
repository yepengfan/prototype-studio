import XCTest

/// Starting the simulator costs far more than a step, so this one walk makes every mistake and goes on after each.
@MainActor
func walk(_ walk: Walk) throws {
    try walk.page("list")
    XCTExpectFailure("known") { XCTFail("not counted") }
    XCTAssertEqual(1, 2, "one note is new")

    // What the prototype itself opens lies over the page too, and nothing is wrong with that.
    try walk.tap("Remove")
    try walk.state("list", "alert")
    try walk.tap("Remove it")
    try walk.tap("Share")
    try walk.state("list", "sheet")
    try walk.restart()
    try walk.tap("Sort")
    try walk.state("list", "menu")
    try walk.restart()
    try walk.tap("Shopping")
    try walk.page("editor")
    try walk.type(" list", into: "Title")
    try walk.state("editor", "typed")
    fails { try walk.type("x", into: "Note") }

    try walk.restart(state: "still")
    fails { try walk.tap("Nothing stored") }
    fails { try walk.drag("Nothing stored", by: CGSize(width: 0, height: 60), hold: 0.6) }

    try walk.restart()
    fails { try walk.tap("Remind me") }
    XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.buttons.firstMatch.tap()
    try walk.see("Never there")
}

@MainActor
private func fails(line: UInt = #line, _ step: () throws -> Void) {
    do {
        try step()
        XCTFail("this must not pass", line: line)
    } catch {
        XCTFail((error as? WalkError)?.message ?? "\(error)", line: line)
    }
}
