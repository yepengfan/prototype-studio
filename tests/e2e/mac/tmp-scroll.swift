import SwiftUI

nonisolated func walk(_ walk: Walk) throws {
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // OLD
    try walk.restart()
    Walk.settles = true
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // NEW
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    Thread.sleep(forTimeInterval: 1)
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // PAUSE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // NOTYPE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38"); try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // TWICE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // OLD
    try walk.restart()
    Walk.settles = true
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // NEW
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    Thread.sleep(forTimeInterval: 1)
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // PAUSE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // NOTYPE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38"); try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // TWICE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // OLD
    try walk.restart()
    Walk.settles = true
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // NEW
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    Thread.sleep(forTimeInterval: 1)
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // PAUSE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // NOTYPE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38"); try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // TWICE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // OLD
    try walk.restart()
    Walk.settles = true
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // NEW
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    Thread.sleep(forTimeInterval: 1)
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // PAUSE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // NOTYPE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38"); try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // TWICE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // OLD
    try walk.restart()
    Walk.settles = true
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // NEW
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    Thread.sleep(forTimeInterval: 1)
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // PAUSE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // NOTYPE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38"); try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // TWICE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // OLD
    try walk.restart()
    Walk.settles = true
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // NEW
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    Thread.sleep(forTimeInterval: 1)
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // PAUSE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // NOTYPE
    try walk.restart()
    Walk.settles = false
    try walk.click("Notes"); try walk.page("notes")
    try walk.type("New name", into: "Name", replacing: true, submit: true); try walk.type("Second line", into: "Note", replacing: true)
    try walk.scroll(.right, in: "Swatch 1")
    try walk.click("Swatch 38"); try walk.click("Swatch 38")
    try walk.see("Swatch 38 used") // TWICE
}
