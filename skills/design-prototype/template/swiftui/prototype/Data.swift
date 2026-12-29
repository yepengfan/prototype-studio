import Foundation

/// Demo data for the whole flow. Keep dates fixed, so every screenshot is the same.
struct Item: Identifiable, Hashable {
    let id: String
    let name: String

    static let samples = [Item(id: "1", name: "First item")]
}
