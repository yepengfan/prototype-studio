import XCTest

@MainActor
func walk(_ walk: Walk) throws {
    // The keyboard and an alert of the prototype itself lie over the page, and nothing is wrong with that.
    try walk.page("list")
    try walk.tap("Remove")
    try walk.state("list", "alert")
    try walk.tap("Remove it")
    try walk.tap("Shopping")
    try walk.page("editor")
    try walk.type(" list", into: "Title")
    try walk.state("editor", "typed")
    if walk.look == "light" {
        try walk.restart()
        try walk.tap("Share")
        try walk.state("list", "sheet")
        try walk.restart()
        try walk.tap("Sort")
        try walk.state("list", "menu")
    }
}
