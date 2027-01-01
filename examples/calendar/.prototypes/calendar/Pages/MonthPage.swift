import SwiftUI

struct MonthPage: View {
    @Environment(Planner.self) private var planner

    var body: some View {
        MonthGrid(
            month: Planner.date(Planner.today),
            items: planner.shown.map { .init(id: $0.id, title: $0.title, start: Planner.date($0.day, $0.start), color: planner.source($0.source).color) },
            today: Planner.date(Planner.today),
            selection: planner.selected,
            showsWeekends: planner.showsWeekends,
            firstWeekday: planner.weekStartsMonday ? 2 : 1,
            onOpen: planner.open
        ) { id in
            Button("Open") { planner.open(id) }
            Button("Move to next day") { planner.move(id, days: 1) }
            Divider()
            Button("Delete", role: .destructive) { planner.events.removeAll { $0.id == id } }
        }
        .newComponent("MonthGrid")
        .prototypePage("month")
    }
}
