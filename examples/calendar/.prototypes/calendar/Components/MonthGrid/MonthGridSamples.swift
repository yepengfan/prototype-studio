import SwiftUI

struct MonthGridSamples: View {
    var body: some View {
        Sample("A usual month, one event selected") {
            grid([item(6, "Design review", .blue), item(14, "Lunch with Noor", .green), item(14, "Rehearsal", .purple, hour: 19), item(23, "Train to Lakeside", .green)], selection: "14-Rehearsal")
        }
        Sample("Empty") { grid([]) }
        Sample("More events than a day can show, and long titles") {
            grid((0..<7).map { item(14, ["Breakfast", "Standup", "Interviews", "Lunch", "Call", "Gym", "Dinner"][$0], .orange, hour: 8 + $0) } + [item(21, "Presentation of the results to everybody who took part", .blue)])
        }
        Sample("Without weekends, the week begins on Sunday") { grid([item(13, "Roadmap", .blue)], weekends: false, first: 1) }
    }

    private func grid(_ items: [MonthGrid<Button<Text>>.Item], selection: String? = nil, weekends: Bool = true, first: Int = 2) -> some View {
        MonthGrid(month: Self.date(1), items: items, today: Self.date(14), selection: selection, showsWeekends: weekends, firstWeekday: first, onOpen: { _ in }) { _ in Button("Open") {} }
            .frame(height: 440)
    }

    private func item(_ day: Int, _ title: String, _ color: Color, hour: Int = 9) -> MonthGrid<Button<Text>>.Item {
        .init(id: "\(day)-\(title)", title: title, start: Self.date(day, hour), color: color)
    }

    private static func date(_ day: Int, _ hour: Int = 0) -> Date {
        Calendar.current.date(from: DateComponents(year: 2026, month: 10, day: day, hour: hour)) ?? .now
    }
}
