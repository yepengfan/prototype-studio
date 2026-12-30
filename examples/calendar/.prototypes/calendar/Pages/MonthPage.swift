import SwiftUI

struct MonthPage: View {
    @Environment(Planner.self) private var planner
    /// October 1, 2026 is a Thursday.
    private let weeks = (0..<5).map { week in (0..<7).map { week * 7 + $0 - 2 } }
    private let names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

    var body: some View {
        let columns = planner.showsWeekends ? 7 : 5
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                ForEach(names.prefix(columns), id: \.self) { name in
                    Text(name).font(.subheadline).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .trailing).padding(.trailing, 8)
                }
            }
            .padding(.vertical, 6)
            Divider()
            Grid(horizontalSpacing: 0, verticalSpacing: 0) {
                ForEach(weeks, id: \.self) { week in
                    GridRow {
                        ForEach(week.prefix(columns), id: \.self) { day in
                            DayCell(day: day).overlay(alignment: .trailing) { HStack { Divider() } }.overlay(alignment: .bottom) { Divider() }
                        }
                    }
                }
            }
        }
        .prototypePage("month")
    }
}

private struct DayCell: View {
    @Environment(Planner.self) private var planner
    let day: Int

    var body: some View {
        let inMonth = (1...31).contains(day)
        VStack(alignment: .leading, spacing: 2) {
            HStack {
                Spacer()
                Text("\(day < 1 ? day + 30 : day > 31 ? day - 31 : day)")
                    .font(.callout.weight(day == Planner.today ? .semibold : .regular))
                    .foregroundStyle(day == Planner.today ? AnyShapeStyle(.white) : inMonth ? AnyShapeStyle(.primary) : AnyShapeStyle(.tertiary))
                    .frame(minWidth: 22, minHeight: 22)
                    .background { if day == Planner.today { Circle().fill(.red) } }
            }
            ForEach(planner.events(on: day)) { EventChip(event: $0) }
            Spacer(minLength: 0)
        }
        .padding(4)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(inMonth ? Color.clear : Color.primary.opacity(0.03))
    }
}

struct EventChip: View {
    @Environment(Planner.self) private var planner
    let event: Event

    var body: some View {
        let color = planner.source(event.source).color
        Button { planner.open(event) } label: {
            HStack(spacing: 4) {
                Circle().fill(color).frame(width: 6, height: 6)
                Text(event.title).lineLimit(1)
                Spacer(minLength: 0)
            }
            .font(.callout)
            .padding(.horizontal, 5)
            .padding(.vertical, 2)
            .background(color.opacity(planner.selected == event.id ? 0.35 : 0.14), in: .rect(cornerRadius: 5))
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(event.title)
        .accessibilityIdentifier("event-\(event.id)")
        .help("\(event.title), \(event.time)")
        .contextMenu {
            Button("Open") { planner.open(event) }
            Button("Move to next day") { move(1) }
            Divider()
            Button("Delete", role: .destructive) { planner.events.removeAll { $0.id == event.id } }
        }
    }

    private func move(_ days: Int) {
        if let at = planner.events.firstIndex(where: { $0.id == event.id }) { planner.events[at].day += days }
    }
}
