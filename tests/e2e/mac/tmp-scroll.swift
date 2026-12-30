import SwiftUI

nonisolated func walk(_ walk: Walk) throws {
    func one(_ press: Double, line: Int = #line) throws {
        Walk.pressTime = press
        try walk.click("Notes"); try walk.page("notes"); try walk.click("Swatch 3"); try walk.see("Swatch 3 used", line: line); try walk.click("Swatch 5"); try walk.see("Swatch 5 used", line: line)
    }
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
    try walk.restart()
    try one(0) // OLD
    try walk.restart()
    try one(0.06) // NEW
}
