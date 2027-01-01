import SwiftUI

@Observable final class Book { static let shared = Book(); var entries = ["Rent", "Paper"]; var log = "nothing yet"; var totals = false }

struct Flow: View {
    @State private var side = false
    @State private var bottom = false
    @State private var right = false
    private var book: Book { .shared }
    var body: some View {
        HStack(spacing: 0) {
            VStack { Button("Filter") { side = true }.popover(isPresented: $side, arrowEdge: .leading) { Panel(title: "Filter by account") { book.log = $0 }.newComponent("Panel") }; Spacer() }.frame(width: 120).padding()
            Divider()
            VStack {
                Text("Last: \(book.log)")
                if book.totals { Text("Total 42") }
                List(book.entries, id: \.self) { Text($0) }
                Button("Details") { bottom = true }.popover(isPresented: $bottom, arrowEdge: .bottom) { Panel(title: "All details") { book.log = $0 }.newComponent("Panel") }.padding()
            }
            Divider()
            VStack { Button("Share out") { right = true }.popover(isPresented: $right, arrowEdge: .trailing) { Panel(title: "Share the cost") { book.log = $0 }.newComponent("Panel") }; Spacer() }.frame(width: 120).padding()
        }
        .prototypePage("ledger")
    }
}

