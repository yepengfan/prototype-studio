import XCTest

/// Taps through the flow like a user, from the first page to the last. The
/// reviewer can click exactly what is tapped here, so use every control that matters.
@MainActor
func walk(_ walk: Walk) throws {
    try walk.page("home")
    // try walk.tap("First item")
    // try walk.page("detail")
    // try walk.tap("Choose a date")
    // try walk.state("detail", "date")
    // try walk.back()
}
