import SwiftUI

struct Item: Identifiable {
    let id: Int
    var name: String { "Board \(id)" }
    var origin: String { "Mill \(id % 7)" }
    var place: String { "Shelf \(id % 9)" }
}

struct StockPage: View {
    @State private var chosen: Item.ID?
    @State private var order = [KeyPathComparator(\Item.id)]
    private var items: [Item] { (1...200).map(Item.init).sorted(using: order) }

    var body: some View {
        VStack(alignment: .leading) {
            Table(items, selection: $chosen, sortOrder: $order) {
                TableColumn("Name", value: \.name)
                TableColumn("Place", value: \.place).width(300)
                TableColumn("Origin", value: \.origin).width(700)
            }
            Text(order.first?.keyPath == \Item.place ? "By shelf" : order.first?.keyPath == \Item.origin ? "By mill" : "By number")
            Text(chosen.map { "Chosen: \($0)" } ?? "Nothing chosen").padding(8)
        }
        .navigationTitle("Stock")
        .prototypePage("stock")
    }
}
