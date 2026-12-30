import SwiftUI

struct Item: Identifiable {
    let id: Int
    var name: String { "Board \(id)" }
    var place: String { "Shelf \(id % 9)" }
}

struct StockPage: View {
    @State private var chosen: Item.ID?
    private let items = (1...200).map(Item.init)

    var body: some View {
        VStack(alignment: .leading) {
            Table(items, selection: $chosen) {
                TableColumn("Name", value: \.name)
                TableColumn("Place", value: \.place)
            }
            Text(chosen.map { "Chosen: \($0)" } ?? "Nothing chosen").padding(8)
        }
        .navigationTitle("Stock")
        .prototypePage("stock")
    }
}
