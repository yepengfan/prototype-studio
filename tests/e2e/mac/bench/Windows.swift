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
                item("Questions", "?", .command)
                item("Bigger", "+", .command)
                item("Grain", "g", [.command, .shift])
            }
        }
    }

    private func item(_ name: String, _ key: KeyEquivalent, _ modifiers: EventModifiers) -> some View {
        Button(name) { History.shared.last = "Last: \(name)" }.keyboardShortcut(key, modifiers: modifiers)
    }
}
