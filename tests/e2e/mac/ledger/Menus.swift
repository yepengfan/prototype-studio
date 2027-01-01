import SwiftUI

struct Menus: Commands {
    @Bindable private var book = Book.shared
    var body: some Commands {
        CommandGroup(replacing: .newItem) { Button("New Entry") { book.entries.append("Made by command"); book.log = "made" }.keyboardShortcut("n") }
        CommandMenu("Entry") {
            Button("Mark as Paid") { book.log = "paid" }
            Button("Never") {}.disabled(true)
            Toggle("Show Totals", isOn: $book.totals)
            Menu("Export") { Button("As Table") { book.log = "table" } }
        }
        CommandGroup(replacing: .help) { Button("Ledger Help") { book.log = "help" } }
    }
}
