import SwiftUI

/// One plant in a list: its picture, name, place and how urgently it needs water.
public struct PlantRow: View {
    private let name: String
    private let place: String
    private let symbol: String
    private let care: Care

    /// - Parameter symbol: An SF Symbol that stands for the plant.
    public init(name: String, place: String, symbol: String, care: Care) {
        self.name = name
        self.place = place
        self.symbol = symbol
        self.care = care
    }

    public var body: some View {
        HStack(alignment: .top, spacing: 14) {
            PlantPicture(symbol: symbol)
            VStack(alignment: .leading, spacing: 4) {
                Text(name).font(.headline)
                Text(place).font(.subheadline).foregroundStyle(.secondary)
                CareTag(care).padding(.top, 2)
            }
        }
        .padding(.vertical, 4)
    }
}

/// Only used inside this package.
struct PlantPicture: View {
    let symbol: String
    @ScaledMetric(relativeTo: .title3) private var size = 44

    var body: some View {
        Image(systemName: symbol)
            .font(.title3)
            .foregroundStyle(Color.leaf)
            .frame(width: size, height: size)
            .background(Color.leaf.opacity(0.14), in: .rect(cornerRadius: 12))
    }
}
