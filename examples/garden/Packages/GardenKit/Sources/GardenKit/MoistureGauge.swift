import SwiftUI

/// Soil moisture from 0 (dry) to 1 (wet).
public struct MoistureGauge: View {
    private let level: Double

    public init(level: Double) { self.level = level }

    public var body: some View {
        Gauge(value: level) {
            Text("Soil moisture")
        } currentValueLabel: {
            Text(level, format: .percent.precision(.fractionLength(0)))
        }
        .gaugeStyle(.linearCapacity)
        .tint(level < 0.3 ? Color.orange : Color.leaf)
    }
}
