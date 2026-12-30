import SwiftUI

struct Flow: View {
    @State private var place: String? = "Tools"

    var body: some View {
        NavigationSplitView {
            List(["Tools", "Stock", "Notes"], id: \.self, selection: $place) { Label($0, systemImage: "hammer") }
        } detail: {
            switch place {
            case "Stock": StockPage()
            case "Notes": NotesPage()
            default: ToolsPage()
            }
        }
    }
}
