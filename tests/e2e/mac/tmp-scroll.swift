import SwiftUI

nonisolated func walk(_ walk: Walk) throws {
    func notes() throws { try walk.click("Notes"); try walk.page("notes") }
    try notes(); try walk.click("Swatch 3"); try walk.see("Swatch 3 used")
    try walk.restart(); try notes(); try walk.type("Second", into: "Note", replacing: true); try walk.click("Swatch 3"); try walk.see("Swatch 3 used")
    try walk.restart(); try notes(); try walk.scroll(.right, in: "Swatch 1"); try walk.click("Swatch 10"); try walk.see("Swatch 10 used")
    try walk.restart(); try notes(); try walk.click("Swatch 38"); try walk.see("Swatch 38 used")
    try walk.restart(); try notes(); try walk.click("Swatch 38"); try walk.click("Swatch 38"); try walk.see("Swatch 38 used")
    try walk.restart(); try notes(); try walk.scroll(.right, in: "Swatch 1"); try walk.state("notes", "x"); Thread.sleep(forTimeInterval: 2); try walk.click("Swatch 10"); try walk.see("Swatch 10 used")
    try walk.restart(); try notes(); try walk.scroll(.right, in: "Swatch 1"); try walk.click("Hidden by nothing"); try walk.see("Reached")
    try walk.restart(); try notes(); try walk.scroll(.right, in: "Swatch 1"); try walk.click("Swatch 10"); try walk.click("Swatch 11"); try walk.see("Swatch 11 used")
}
