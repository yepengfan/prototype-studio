import Foundation
import GardenKit
import Observation

struct Watering: Identifiable, Hashable {
    let id: Int
    let day: String
    let amount: Int
}

struct Plant: Identifiable, Hashable {
    let id: String
    let name: String
    let place: String
    let symbol: String
    var care: Care
    var moisture: Double
    var waterings: [Watering]
}

/// Shared by all pages, so a watering logged on one page shows on the others.
@Observable
final class Garden {
    var plants: [Plant] = Prototype.state == "empty" ? [] : [
        Plant(id: "monstera", name: "Monstera", place: "Living room", symbol: "leaf.fill", care: .today, moisture: 0.18,
              waterings: [Watering(id: 2, day: "Monday, 14 June", amount: 400), Watering(id: 1, day: "Sunday, 6 June", amount: 350)]),
        Plant(id: "lemon", name: "Lemon tree", place: "Balcony, south side", symbol: "tree.fill", care: .today, moisture: 0.24,
              waterings: [Watering(id: 1, day: "Tuesday, 15 June", amount: 900)]),
        Plant(id: "basil", name: "Basil", place: "Kitchen window", symbol: "camera.macro", care: .soon, moisture: 0.46,
              waterings: [Watering(id: 1, day: "Thursday, 17 June", amount: 150)]),
        Plant(id: "snake", name: "Snake plant", place: "Hallway", symbol: "laurel.leading", care: .fine, moisture: 0.71,
              waterings: [Watering(id: 1, day: "Tuesday, 1 June", amount: 200)]),
        Plant(id: "fern", name: "Boston fern", place: "Bathroom shelf next to the window", symbol: "leaf", care: .fine, moisture: 0.82,
              waterings: [Watering(id: 1, day: "Friday, 18 June", amount: 250)]),
    ]

    func water(_ id: Plant.ID, amount: Int) {
        guard let index = plants.firstIndex(where: { $0.id == id }) else { return }
        plants[index].waterings.insert(Watering(id: plants[index].waterings.count + 1, day: "Today", amount: amount), at: 0)
        plants[index].care = .fine
        plants[index].moisture = 0.88
    }
}
