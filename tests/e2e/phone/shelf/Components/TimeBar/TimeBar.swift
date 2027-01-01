import SwiftUI

/// One piece of work on a scale of hours. It can be dragged to another time, in quarters of an hour.
struct TimeBar: View {
    let title: String
    let hours: Range<Int>
    /// Quarters of an hour after the first one.
    let start: Int
    let onMove: (Int) -> Void

    @ScaledMetric private var hour = 60.0
    @State private var moved = 0
    private var at: Int { place(start + moved) }

    var body: some View {
        HStack(alignment: .top) {
            VStack(spacing: 0) { ForEach(hours, id: \.self) { Text(verbatim: "\($0):00").frame(height: hour, alignment: .top) } }
            ZStack(alignment: .topLeading) {
                Color.clear
                Text(title).lineLimit(1).padding(8).frame(maxWidth: .infinity, alignment: .leading).background(.orange.opacity(0.4))
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(String(format: "%@, %d:%02d", title, hours.lowerBound + at / 4, at % 4 * 15))
                    .accessibilityAdjustableAction { onMove(place(start + ($0 == .increment ? 1 : -1))) }
                    .offset(y: Double(at) * hour / 4)
                    .gesture(DragGesture(coordinateSpace: .global)
                        .onChanged { moved = Int(($0.translation.height / (hour / 4)).rounded()) }
                        .onEnded { _ in onMove(at); moved = 0 })
            }
        }
        .frame(height: Double(hours.count) * hour)
    }

    private func place(_ quarters: Int) -> Int { min(max(quarters, 0), (hours.count - 1) * 4) }
}
