import GardenKit
import SwiftUI

struct PlantsPage: View {
    @Environment(Garden.self) private var garden
    @State private var query = ""

    private var shown: [Plant] {
        query.isEmpty ? garden.plants : garden.plants.filter { "\($0.name) \($0.place)".localizedCaseInsensitiveContains(query) }
    }

    var body: some View {
        List {
            if !shown.isEmpty {
                Section { StreakBanner() }
                Section("\(shown.count) plants") {
                    ForEach(shown) { plant in
                        NavigationLink(value: Page.plant(plant.id)) {
                            PlantRow(name: plant.name, place: plant.place, symbol: plant.symbol, care: plant.care)
                        }
                    }
                }
            }
        }
        .overlay {
            if garden.plants.isEmpty {
                ContentUnavailableView("No plants yet", systemImage: "leaf", description: Text("Plants you add in the app show up here."))
            } else if shown.isEmpty {
                ContentUnavailableView.search(text: query)
            }
        }
        .searchable(text: $query, prompt: "Name or place")
        .navigationTitle("My plants")
        .prototypePage("plants")
    }
}
