import GardenKit
import SwiftUI

struct PlantPage: View {
    let id: Plant.ID
    @Binding var path: [Page]
    @Environment(Garden.self) private var garden
    @State private var asking = false
    @State private var reminder: String?

    var body: some View {
        if let plant = garden.plants.first(where: { $0.id == id }) {
            List {
                Section {
                    PlantRow(name: plant.name, place: plant.place, symbol: plant.symbol, care: plant.care)
                    MoistureGauge(level: plant.moisture)
                }
                Section("Last waterings") {
                    ForEach(plant.waterings) { watering in
                        LabeledContent(watering.day, value: "\(watering.amount) ml")
                    }
                }
                Section {
                    Button("Remind me later", systemImage: "bell") { asking = true }
                        .confirmationDialog("When should we remind you?", isPresented: $asking, titleVisibility: .visible) {
                            ForEach(["this evening", "tomorrow morning", "in two days"], id: \.self) { time in
                                Button(time.prefix(1).uppercased() + time.dropFirst()) { reminder = time }
                            }
                        }
                } footer: {
                    if let reminder { Text("We will remind you \(reminder).") }
                }
            }
            .safeAreaInset(edge: .bottom) {
                Button("Log watering") { path.append(.log(id)) }
                    .buttonStyle(GardenButtonStyle())
                    .padding(.horizontal)
                    .padding(.vertical, 8)
                    .background(.bar)
            }
            .navigationTitle(plant.name)
            .navigationBarTitleDisplayMode(.inline)
            .prototypePage("plant")
        }
    }
}
