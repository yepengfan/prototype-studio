// Part of the design-prototype skill. Finds the commands a prototype put into the menu bar, by
// their names, and runs them. The menu bar itself is never opened: it belongs to the app in
// front, which is the user's.
import SwiftUI

extension MenuDrawing {
    /// A command and where it is: "Entry > Export > As Table".
    nonisolated struct Command: @unchecked Sendable {
        let path: [String], item: NSMenuItem, menu: NSMenu
        var name: String { path.joined(separator: " > ") }
        /// SwiftUI gives every Button and Toggle this action, and a disabled one none. What else is there belongs to macOS.
        @MainActor var own: Bool { item.action.map { NSStringFromSelector($0) == "menuAction:" } ?? true }

        /// What SwiftUI itself does when a person chooses it.
        @MainActor func run() {
            guard let at = menu.items.firstIndex(of: item) else { Desk.lost = item.title; return }
            menu.performActionForItem(at: at)
        }
    }

    /// All commands, as they are now.
    static var commands: [Command] {
        func inside(_ menu: NSMenu, _ path: [String]) -> [Command] {
            menu.delegate?.menuNeedsUpdate?(menu)
            menu.update()
            return menu.items.filter { !$0.isHidden && !$0.isSeparatorItem }.flatMap { item in
                item.submenu.map { inside($0, path + [item.title]) } ?? [Command(path: path + [item.title], item: item, menu: menu)]
            }
        }
        return NSApp.mainMenu.map { inside($0, []) } ?? []
    }
}
