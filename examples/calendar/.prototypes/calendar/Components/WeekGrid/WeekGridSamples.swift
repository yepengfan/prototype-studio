import SwiftUI

struct WeekGridSamples: View {
    var body: some View {
        Sample("A usual week, one event selected") {
            grid([item("Roadmap", day: 13, 9.5, 1.5, .blue), item("Lunch with Noor", day: 14, 12, 1, .green), item("Interviews", day: 15, 10, 3, .blue)], selection: "Interviews")
        }
        Sample("Empty") { grid([]) }
        Sample("Overlapping events share the width") {
            grid([item("Workshop", day: 13, 9, 4, .blue), item("Call", day: 13, 9.5, 1, .orange), item("Dentist", day: 13, 10, 1.5, .green), item("Lunch", day: 13, 11, 1, .purple), item("Gym", day: 15, 9, 1, .green), item("Standup", day: 15, 9.5, 0.5, .blue)])
        }
        Sample("Very short, and long titles") {
            grid([item("Take the bread out", day: 12, 9, 0.25, .orange), item("Presentation of the results to everybody who took part", day: 14, 10, 2, .blue), item("Conversation about the allotment", day: 16, 11, 0.5, .green)])
        }
        Sample("A single day") { grid([item("Autumn hike", day: 14, 9, 4, .green)], days: 14...14) }
    }

    private func grid(_ items: [WeekGrid.Item], days: ClosedRange<Int> = 12...16, selection: String? = nil) -> some View {
        WeekGrid(days: days.map { Self.date($0, 0) }, items: items, today: Self.date(14, 0), hours: 9..<14, selection: selection, onOpen: { _ in })
    }

    private func item(_ title: String, day: Int, _ start: Double, _ hours: Double, _ color: Color) -> WeekGrid.Item {
        .init(id: title, title: title, start: Self.date(day, start), end: Self.date(day, start + hours), color: color)
    }

    private static func date(_ day: Int, _ hour: Double) -> Date {
        Calendar.current.date(from: DateComponents(year: 2026, month: 10, day: day, hour: Int(hour), minute: Int(hour.truncatingRemainder(dividingBy: 1) * 60))) ?? .now
    }
}
