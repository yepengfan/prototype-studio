import SwiftUI

struct Flow: View {
    @State private var place: String? = "Tools"

    var body: some View {
        NavigationSplitView {
            List(["Tools", "Stock", "Notes", "Plan"], id: \.self, selection: $place) { place in
                Label(place, systemImage: "hammer").badge(place == "Stock" ? 240 : place == "Notes" ? 1 : 0).accessibilityIdentifier("place-\(place)")
            }
        } detail: {
            switch place {
            case "Stock": StockPage()
            case "Notes": NotesPage()
            case "Plan": PlanPage()
            default: ToolsPage()
            }
        }
    }
}
