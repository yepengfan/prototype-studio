import Charts
import SwiftUI

struct TotalsPage: View {
    @Environment(Planner.self) private var planner

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Hours in October").font(.headline)
            Chart(planner.sources) { source in
                BarMark(x: .value("Hours", planner.events.filter { $0.source == source.id }.map(\.hours).reduce(0, +)), y: .value("Calendar", source.name))
                    .foregroundStyle(source.color)
                    .cornerRadius(4)
            }
            .chartYAxis { AxisMarks(preset: .extended, position: .leading) { AxisValueLabel(centered: true, horizontalSpacing: 8) } }
            .chartXAxis { AxisMarks(preset: .aligned, values: [0, 5, 10]) { AxisGridLine(); AxisValueLabel() } }
            .chartXScale(domain: 0...10)
            .frame(width: 380, height: 180)
        }
        .padding(20)
        .prototypePage("totals")
    }
}
