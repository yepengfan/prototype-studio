import SwiftUI

/// Clicks through the flow like a user, from the first page to the last. The
/// reviewer can click exactly what is clicked here, so use every control that matters.
nonisolated func walk(_ walk: Walk) throws {
    try walk.page("home")
    // try walk.click("Add item")
    // try walk.state("home", "adding")
    // try walk.type("Paint", into: "Name")
    // try walk.click("Save")
    // try walk.see("Paint")
}
