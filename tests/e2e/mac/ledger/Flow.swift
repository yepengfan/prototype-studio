import SwiftUI

@Observable final class Book { static let shared = Book(); var entries = ["Rent", "Paper"]; var log = "nothing yet"; var totals = false }

struct Flow: View {
    @State private var side = false
    @State private var bottom = false
    @State private var right = false
    private var book: Book { .shared }
    var body: some View {
        HStack(spacing: 0) {
            VStack { Button("Filter") { side = true }.popover(isPresented: $side, arrowEdge: .leading) { Panel(title: "Filter by account") }; Spacer() }.frame(width: 120).padding()
            Divider()
            VStack {
                Text("Last: \(book.log)")
                if book.totals { Text("Total 42") }
                List(book.entries, id: \.self) { Text($0) }
                Button("Details") { bottom = true }.popover(isPresented: $bottom, arrowEdge: .bottom) { Panel(title: "All details") }.padding()
            }
            Divider()
            VStack { Button("Share out") { right = true }.popover(isPresented: $right, arrowEdge: .trailing) { Panel(title: "Share the cost") }; Spacer() }.frame(width: 120).padding()
        }
        .prototypePage("ledger")
    }
}

struct Panel: View {
    let title: String
    var body: some View { VStack(alignment: .leading) { Text(title).font(.headline); ForEach(1..<8) { Text("Line \($0) of this panel") }; Button("Apply") { Book.shared.log = title } }.padding().frame(width: 260, alignment: .leading) }
}
