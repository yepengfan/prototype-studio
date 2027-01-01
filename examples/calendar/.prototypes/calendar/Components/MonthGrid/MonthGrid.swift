import SwiftUI

/// A month with its events. What does not fit into a day is in a menu under the others.
struct MonthGrid<Actions: View>: View {
    struct Item: Identifiable {
        let id: String
        let title: String
        let start: Date
        let color: Color
    }

    /// Any day of the month to show.
    let month: Date
    let items: [Item]
    var today: Date = .now
    var selection: Item.ID?
    var showsWeekends = true
    /// As in Calendar: 1 is Sunday, 2 is Monday. Without it, as the region has it.
    var firstWeekday: Int?
    let onOpen: (Item.ID) -> Void
    /// The context menu of an event.
    @ViewBuilder let actions: (Item.ID) -> Actions

    @Environment(\.calendar) private var region
    private var calendar: Calendar {
        var calendar = region
        calendar.firstWeekday = firstWeekday ?? region.firstWeekday
        return calendar
    }

    /// Whole weeks, from the one with the first of the month to the one with the last.
    private var weeks: [[Date]] {
        guard let month = calendar.dateInterval(of: .month, for: month), var week = calendar.dateInterval(of: .weekOfYear, for: month.start) else { return [] }
        var weeks: [[Date]] = []
        while week.start < month.end {
            weeks.append((0..<7).compactMap { calendar.date(byAdding: .day, value: $0, to: week.start) }.filter { showsWeekends || !calendar.isDateInWeekend($0) })
            guard let next = calendar.dateInterval(of: .weekOfYear, for: week.end) else { break }
            week = next
        }
        return weeks
    }

    var body: some View {
        let weeks = weeks
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                ForEach(weeks.first ?? [], id: \.self) { day in
                    Text(day, format: .dateTime.weekday(.abbreviated)).font(.subheadline).foregroundStyle(.secondary)
                        .lineLimit(1)
                        .frame(minWidth: 0, maxWidth: .infinity, alignment: .trailing).padding(.trailing, 8)
                }
            }
            .padding(.vertical, 6)
            Divider()
            Grid(horizontalSpacing: 0, verticalSpacing: 0) {
                ForEach(weeks, id: \.self) { week in
                    GridRow {
                        ForEach(week, id: \.self) { day in
                            cell(day).overlay(alignment: .trailing) { HStack { Divider() } }.overlay(alignment: .bottom) { Divider() }
                        }
                    }
                }
            }
        }
    }

    private func cell(_ day: Date) -> some View {
        let isToday = calendar.isDate(day, inSameDayAs: today)
        let inMonth = calendar.isDate(day, equalTo: month, toGranularity: .month)
        let all = items.filter { calendar.isDate($0.start, inSameDayAs: day) }.sorted { $0.start < $1.start }
        return VStack(alignment: .leading, spacing: 2) {
            Text(day, format: .dateTime.day())
                .font(.callout.weight(isToday ? .semibold : .regular))
                .foregroundStyle(isToday ? AnyShapeStyle(.white) : inMonth ? AnyShapeStyle(.primary) : AnyShapeStyle(.tertiary))
                .frame(minWidth: 22, minHeight: 22)
                .background { if isToday { Circle().fill(.red) } }
                .frame(maxWidth: .infinity, alignment: .trailing)
                .accessibilityLabel(Text(day, format: .dateTime.weekday(.wide).month(.wide).day()))
                .accessibilityAddTraits(isToday ? .isSelected : [])
            // All of them if there is room, otherwise as many as leave room for the menu.
            ViewThatFits(in: .vertical) {
                ForEach(Array(stride(from: all.count, through: 0, by: -1)), id: \.self) { count in
                    VStack(alignment: .leading, spacing: 2) {
                        ForEach(all.prefix(count)) { event($0) }
                        if count < all.count { more(all.dropFirst(count)) }
                    }
                }
            }
            .frame(maxHeight: .infinity, alignment: .top)
        }
        .padding(4)
        // No event makes its day wider, or the window would grow with them.
        .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(inMonth ? Color.clear : Color.primary.opacity(0.03))
    }

    private func event(_ item: Item) -> some View {
        Button { onOpen(item.id) } label: {
            HStack(spacing: 4) {
                Circle().fill(item.color).frame(width: 6, height: 6)
                Text(item.title).lineLimit(1)
                Spacer(minLength: 0)
            }
            .font(.callout)
            .padding(.horizontal, 5)
            .padding(.vertical, 2)
            .background(item.color.opacity(selection == item.id ? 0.35 : 0.14), in: .rect(cornerRadius: 5))
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(item.title)
        .accessibilityIdentifier("event-\(item.id)")
        .help("\(item.title), \(item.start.formatted(date: .omitted, time: .shortened))")
        .contextMenu { actions(item.id) }
    }

    private func more(_ hidden: ArraySlice<Item>) -> some View {
        Menu("\(hidden.count) more") {
            ForEach(hidden) { item in Button(item.title) { onOpen(item.id) } }
        }
        .menuStyle(.button)
        .buttonStyle(.plain)
        .menuIndicator(.hidden)
        .font(.callout)
        .foregroundStyle(.secondary)
        .lineLimit(1)
        .padding(.leading, 5)
    }
}
