import Charts
import SwiftUI

struct TotalsPage: View {
    @Environment(Planner.self) private var planner

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Hours in October").font(.headline)
            HStack(spacing: 10) {
                VStack(alignment: .trailing, spacing: 0) {
                    ForEach(planner.sources) { Text($0.name).foregroundStyle(.secondary).frame(maxHeight: .infinity) }
                }
                Chart(planner.sources) { source in
                    let hours = planner.events.filter { $0.source == source.id }.map(\.hours).reduce(0, +)
                    BarMark(x: .value("Hours", hours), y: .value("Calendar", source.name))
                        .foregroundStyle(source.color)
                        .cornerRadius(4)
                        .annotation(position: .trailing) { Text(hours, format: .number).monospacedDigit().foregroundStyle(.secondary) }
                }
                .chartXAxis(.hidden)
                .chartYAxis(.hidden)
                .chartXScale(domain: 0...11)
            }
            .frame(width: 380, height: 160)
        }
        .padding(20)
        .prototypePage("totals")
    }
}
