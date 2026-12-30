import SwiftUI

struct Item: Identifiable {
    let id: Int
    var name: String { "Board \(id)" }
    var origin: String { "Mill \(id % 7)" }
    var wood: String { ["Oak", "Ash", "Elm"][id % 3] }
    var place: String { "Shelf \(id % 9)" }
}

struct StockPage: View {
    @State private var chosen: Item.ID?
    @State private var order = [KeyPathComparator(\Item.id)]
    private var items: [Item] { (1...200).map(Item.init).sorted(using: order) }

    private var sorted: String {
        switch order.first?.keyPath {
        case \Item.place: "By shelf"
        case \Item.origin: "By mill"
        case \Item.wood: "By wood"
        default: "By number"
        }
    }

    var body: some View {
        VStack(alignment: .leading) {
            Table(items, selection: $chosen, sortOrder: $order) {
                TableColumn("Name", value: \.name)
                TableColumn("Place", value: \.place).width(300)
                TableColumn("Origin", value: \.origin).width(700)
                TableColumn("Wood", value: \.wood).width(200)
            }
            Text(sorted)
            Text(chosen.map { "Chosen: \($0)" } ?? "Nothing chosen").padding(8)
        }
        .navigationTitle("Stock")
        .prototypePage("stock")
    }
}
