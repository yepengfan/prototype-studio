import SwiftUI

struct Item: Identifiable {
    let id: Int
    var name: String { "Board \(id)" }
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
                TableColumn("Place", value: \.place)
            }
            Text(order.first?.keyPath == \Item.place ? "By shelf" : "By number")
            Text(chosen.map { "Chosen: \($0)" } ?? "Nothing chosen").padding(8)
        }
        .navigationTitle("Stock")
        .prototypePage("stock")
    }
}
