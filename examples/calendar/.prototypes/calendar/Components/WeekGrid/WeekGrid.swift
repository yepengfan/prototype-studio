import SwiftUI

/// Some days side by side, with their events at the height of their time. Events at the same time share the width.
struct WeekGrid: View {
    struct Item: Identifiable {
        let id: String
        let title: String
        let start: Date
        let end: Date
        let color: Color
    }

    let days: [Date]
    let items: [Item]
    var today: Date = .now
    /// The hours that can be scrolled to.
    var hours = 0..<24
    var selection: Item.ID?
    let onOpen: (Item.ID) -> Void
    /// Without it, events stay where they are.
    var onMove: ((Item.ID, _ start: Date) -> Void)?

    @Environment(\.calendar) private var calendar
    @State private var moving: (id: Item.ID, by: CGSize)?
    @State private var width = 0.0
    private let hour = 44.0
    private let scale = 52.0

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                Color.clear.frame(width: scale, height: 1)
                ForEach(days, id: \.self) { day in
                    let isToday = calendar.isDate(day, inSameDayAs: today)
                    Text("\(day.formatted(.dateTime.weekday(.abbreviated))) \(day.formatted(.dateTime.day()))")
                        .fontWeight(isToday ? .semibold : .regular)
                        .foregroundStyle(isToday ? .red : .primary)
                        .lineLimit(1)
                        .frame(minWidth: 0, maxWidth: .infinity)
                }
            }
            .padding(.vertical, 8)
            Divider()
            ScrollView {
                HStack(alignment: .top, spacing: 0) {
                    VStack(spacing: 0) {
                        ForEach(hours, id: \.self) { at in
                            Text(time(at)).font(.caption).monospacedDigit().foregroundStyle(.secondary).offset(y: -7).frame(width: scale, height: hour, alignment: .top)
                        }
                    }
                    HStack(alignment: .top, spacing: 0) { ForEach(days, id: \.self, content: column) }
                        .onGeometryChange(for: Double.self) { $0.size.width } action: { width = $0 }
                }
                .padding(.top, 8)
            }
        }
    }

    private func time(_ hour: Int) -> String {
        calendar.date(bySettingHour: hour, minute: 0, second: 0, of: days.first ?? today)?.formatted(.dateTime.hour()) ?? ""
    }

    private func column(_ day: Date) -> some View {
        GeometryReader { room in
            ForEach(placed(on: day), id: \.item.id) { place in
                let wide = (room.size.width - 4) / Double(place.of)
                block(place.item, width: wide, height: max(20, place.hours * hour - 2))
                    .frame(width: wide - 2)
                    .offset(x: 3 + wide * Double(place.at), y: place.from * hour)
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: Double(hours.count) * hour)
        .background(alignment: .top) {
            VStack(spacing: 0) { ForEach(hours, id: \.self) { _ in Divider().frame(height: hour, alignment: .top) } }
        }
        .overlay(alignment: .leading) { Divider() }
        // What is moved lies over the days to its right.
        .zIndex(items.contains { $0.id == moving?.id && calendar.isDate($0.start, inSameDayAs: day) } ? 1 : 0)
    }

    private func block(_ item: Item, width: Double, height: Double) -> some View {
        let by = moving?.id == item.id ? moving?.by : nil
        let start = by.map { target(of: item, $0) } ?? item.start
        return Button { onOpen(item.id) } label: {
            VStack(alignment: .leading, spacing: 1) {
                // A narrow second line would only break words apart.
                Text(item.title).font(.callout.weight(.medium)).lineLimit(height > 60 && width > 60 ? 2 : 1)
                if height > 36 { Text("\(start.formatted(date: .omitted, time: .shortened)) - \(start.addingTimeInterval(item.end.timeIntervalSince(item.start)).formatted(date: .omitted, time: .shortened))").font(.caption).foregroundStyle(.secondary).lineLimit(1) }
            }
            .padding(.horizontal, 7)
            .padding(.vertical, height > 36 ? 5 : 1)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(item.color.opacity(selection == item.id || by != nil ? 0.35 : 0.18), in: .rect(cornerRadius: 6))
            // The lines of the hours do not shine through.
            .background(.background, in: .rect(cornerRadius: 6))
            .overlay(alignment: .leading) { UnevenRoundedRectangle(topLeadingRadius: 6, bottomLeadingRadius: 6).fill(item.color).frame(width: 3) }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .frame(height: height)
        .offset(by.map { snapped($0, of: item) } ?? .zero)
        .highPriorityGesture(
            DragGesture(minimumDistance: 4)
                .onChanged { moving = (item.id, $0.translation) }
                .onEnded { onMove?(item.id, target(of: item, $0.translation)); moving = nil },
            isEnabled: onMove != nil
        )
        .accessibilityLabel(item.title)
        .accessibilityIdentifier("event-\(item.id)")
        .accessibilityValue(item.start.formatted(date: .abbreviated, time: .shortened))
        // The same as dragging, for everybody who cannot.
        .accessibilityActions {
            if let onMove {
                ForEach([("An hour earlier", 0, -60), ("An hour later", 0, 60), ("A day earlier", -1, 0), ("A day later", 1, 0)], id: \.0) { name, days, minutes in
                    Button(name) { onMove(item.id, moved(item, days: days, minutes: minutes)) }
                }
            }
        }
    }

    // MARK: Moving

    /// Whole days and quarters of an hour, and never out of the days and hours that show.
    private func steps(_ by: CGSize, of item: Item) -> (days: Int, quarters: Int) {
        let time = calendar.dateComponents([.hour, .minute], from: item.start)
        let from = (time.hour ?? 0) * 4 + (time.minute ?? 0) / 15
        let first = days.firstIndex { calendar.isDate($0, inSameDayAs: item.start) } ?? 0
        let day = width > 0 ? Int((by.width / width * Double(days.count)).rounded()) : 0
        return (min(max(day, -first), days.count - 1 - first), min(max(Int((by.height / hour * 4).rounded()), hours.lowerBound * 4 - from), hours.upperBound * 4 - 1 - from))
    }

    private func snapped(_ by: CGSize, of item: Item) -> CGSize {
        let steps = steps(by, of: item)
        return CGSize(width: Double(steps.days) * width / Double(max(1, days.count)), height: Double(steps.quarters) * hour / 4)
    }

    private func target(of item: Item, _ by: CGSize) -> Date {
        let (days, quarters) = steps(by, of: item)
        // The days that show need not follow each other: the weekend can be hidden.
        let first = self.days.firstIndex { calendar.isDate($0, inSameDayAs: item.start) } ?? 0
        let apart = calendar.dateComponents([.day], from: self.days[first], to: self.days[first + days]).day ?? 0
        return moved(item, days: apart, minutes: quarters * 15)
    }

    private func moved(_ item: Item, days: Int, minutes: Int) -> Date {
        calendar.date(byAdding: DateComponents(day: days, minute: minutes), to: item.start) ?? item.start
    }

    // MARK: Places

    /// In hours from the top, and which part of the width.
    private struct Place { let item: Item, from: Double, hours: Double, at: Int, of: Int }

    private func placed(on day: Date) -> [Place] {
        let own = items.filter { calendar.isDate($0.start, inSameDayAs: day) }.sorted { ($0.start, $1.end) < ($1.start, $0.end) }
        var places: [Place] = []
        /// Events that touch each other, directly or through others, and when each of their columns is free again.
        var group: [(item: Item, at: Int)] = []
        var free: [Date] = []
        func finish() {
            for (item, at) in group {
                let time = calendar.dateComponents([.hour, .minute], from: item.start)
                places.append(Place(item: item, from: Double(time.hour ?? 0) + Double(time.minute ?? 0) / 60 - Double(hours.lowerBound), hours: item.end.timeIntervalSince(item.start) / 3600, at: at, of: free.count))
            }
            (group, free) = ([], [])
        }
        for item in own {
            if free.allSatisfy({ $0 <= item.start }) { finish() }
            let at = free.firstIndex { $0 <= item.start } ?? free.count
            if at == free.count { free.append(item.end) } else { free[at] = item.end }
            group.append((item, at))
        }
        finish()
        return places
    }
}
