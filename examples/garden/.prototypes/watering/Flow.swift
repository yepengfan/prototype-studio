import SwiftUI

enum Page: Hashable {
    case plant(Plant.ID)
    case log(Plant.ID)
}

/// The first page, and how the pages lead to each other.
struct Flow: View {
    @State private var garden = Garden()
    @State private var path: [Page] = []

    var body: some View {
        NavigationStack(path: $path) {
            PlantsPage()
                .navigationDestination(for: Page.self) { page in
                    switch page {
                    case .plant(let id): PlantPage(id: id, path: $path)
                    case .log(let id): LogPage(id: id, path: $path)
                    }
                }
        }
        .environment(garden)
    }
}
