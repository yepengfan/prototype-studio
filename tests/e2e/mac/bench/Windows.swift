import SwiftUI

@Observable final class History {
    static let shared = History()
    var last = "Last: nothing"
}

struct Windows: Scene {
    var body: some Scene {
        Settings { Text("Settings") }.commands {
            CommandGroup(replacing: .undoRedo) {
                item("Undo", "z", .command)
                item("Redo", "z", [.command, .shift])
            }
            CommandMenu("Paper") {
                item("Outline", "o", [.command, .option])
                item("Plain paper", "p", [.command, .option, .shift])
                item("Knife", "k", [.control, .shift])
                item("Bigger", "+", .command)
                item("Grain", "g", [.command, .shift])
            }
            CommandMenu("Turn") {
                item("Other side", "`", .command)
                item("First sheet", .home, .command)
                item("Last sheet", .end, .command)
                item("Sheet before", .pageUp, .command)
                item("Next sheet", .pageDown, [])
                item("Take out", .deleteForward, .command)
            }
        }
    }

    private func item(_ name: String, _ key: KeyEquivalent, _ modifiers: EventModifiers) -> some View {
        Button(name) { History.shared.last = "Last: \(name)" }.keyboardShortcut(key, modifiers: modifiers)
    }
}
