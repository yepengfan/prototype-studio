import SwiftUI

struct WeekPage: View {
    @Environment(Planner.self) private var planner

    var body: some View {
        // The week around today, from its Monday or its Sunday on.
        let first = planner.weekStartsMonday ? 12 : 11
        let days = (first..<first + 7).map { Planner.date($0) }.filter { planner.showsWeekends || !Calendar.current.isDateInWeekend($0) }
        WeekGrid(
            days: days,
            items: planner.shown.map { .init(id: $0.id, title: $0.title, start: Planner.date($0.day, $0.start), end: Planner.date($0.day, $0.start + $0.hours), color: planner.source($0.source).color) },
            today: Planner.date(Planner.today),
            hours: 7..<22,
            selection: planner.selected,
            onOpen: planner.open,
            onMove: planner.move
        )
        .newComponent("WeekGrid")
        .prototypePage("week")
    }
}
