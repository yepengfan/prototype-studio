import SwiftUI

struct WeekPage: View {
    @Environment(Planner.self) private var planner
    private let hour = 44.0
    private let first = 7
    private let names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

    var body: some View {
        let days = planner.showsWeekends ? 7 : 5
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                Color.clear.frame(width: 48, height: 1)
                ForEach(0..<days, id: \.self) { at in
                    Text("\(names[at]) \(12 + at)")
                        .fontWeight(12 + at == Planner.today ? .semibold : .regular)
                        .foregroundStyle(12 + at == Planner.today ? .red : .primary)
                        .frame(maxWidth: .infinity)
                }
            }
            .padding(.vertical, 8)
            Divider()
            ScrollView {
                HStack(alignment: .top, spacing: 0) {
                    VStack(spacing: 0) {
                        ForEach(first..<22, id: \.self) { Text("\($0):00").font(.caption).monospacedDigit().foregroundStyle(.secondary).frame(width: 48, height: hour, alignment: .top) }
                    }
                    ForEach(0..<days, id: \.self) { at in
                        ZStack(alignment: .top) {
                            VStack(spacing: 0) { ForEach(first..<22, id: \.self) { _ in Divider().frame(height: hour, alignment: .top) } }
                            ForEach(planner.events(on: 12 + at)) { event in
                                block(event).padding(.horizontal, 3).offset(y: (event.start - Double(first)) * hour)
                            }
                        }
                        .frame(maxWidth: .infinity)
                        .overlay(alignment: .leading) { Divider() }
                    }
                }
                .padding(.top, 8)
            }
        }
        .prototypePage("week")
    }

    private func block(_ event: Event) -> some View {
        let color = planner.source(event.source).color
        return Button { planner.open(event) } label: {
            VStack(alignment: .leading, spacing: 1) {
                Text(event.title).font(.callout.weight(.medium)).lineLimit(1)
                if event.hours >= 1 { Text(event.time).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
            }
            .padding(5)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(color.opacity(0.18), in: .rect(cornerRadius: 6))
            .overlay(alignment: .leading) { UnevenRoundedRectangle(topLeadingRadius: 6, bottomLeadingRadius: 6).fill(color).frame(width: 3) }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .frame(height: event.hours * hour - 2)
        .accessibilityLabel(event.title)
    }
}
