import SwiftUI
import UniformTypeIdentifiers

/// A week in which events move to another time or day, in steps of 15 minutes.
struct PlanPage: View {
    struct Entry: Identifiable {
        let id: String
        var day: Int
        /// Quarter hours after 8:00.
        var start: Int
        var length: Int
        var fixed = false
        var time: String { String(format: "%@ %d:%02d", PlanPage.days[day], 8 + start / 4, start % 4 * 15) }
    }

    static let days = ["Mon 12", "Tue 13", "Wed 14", "Thu 15", "Fri 16"]
    private let quarter = 11.0
    @State private var entries = [
        Entry(id: "Varnish the oak", day: 1, start: 8, length: 6),
        Entry(id: "Glue the frame", day: 0, start: 4, length: 4),
        Entry(id: "Closing day", day: 3, start: 2, length: 4, fixed: true),
    ]
    @State private var moving: (id: String, days: Int, quarters: Int)?
    @State private var tools = ["Plane", "Chisel", "Mallet"]
    @State private var dropped = "Nothing dropped"
    @State private var turned = "Not turned"

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(dropped)
                Text("Label for the shelf").draggable("label")
                Text("Shelf").frame(width: 80, height: 30).background(.quaternary).dropDestination(for: String.self) { items, _ in dropped = "Dropped \(items.count)"; return true }
                Text("Knob").padding(6).background(.quaternary, in: .capsule).gesture(LongPressGesture(minimumDuration: 0.4).sequenced(before: DragGesture()).onEnded { if case .second(true, _?) = $0 { turned = "Turned" } })
                Text(turned)
                Dial { turned = "Dial at \($0)" }.frame(width: 60, height: 24)
            }
            .padding(8)
            HStack(spacing: 0) {
                Color.clear.frame(width: 48, height: 1)
                ForEach(Self.days, id: \.self) { Text($0).frame(maxWidth: .infinity) }
            }
            .padding(.vertical, 6)
            Divider()
            ScrollView {
                HStack(alignment: .top, spacing: 0) {
                    VStack(spacing: 0) { ForEach(8..<20, id: \.self) { Text("\($0):00").font(.caption).frame(width: 48, height: quarter * 4, alignment: .top) } }
                    GeometryReader { room in
                        let width = room.size.width / Double(Self.days.count)
                        ForEach(0..<12, id: \.self) { Divider().offset(y: Double($0) * quarter * 4) }
                        ForEach(entries) { block($0, width: width) }
                    }
                }
                .frame(height: quarter * 48)
                .padding(.top, 8)
            }
            List { ForEach(tools, id: \.self) { Text($0) }.onMove { tools.move(fromOffsets: $0, toOffset: $1) } }.frame(height: 90)
        }
        .navigationTitle("Plan")
        .prototypePage("plan")
    }

    @ViewBuilder private func block(_ entry: Entry, width: Double) -> some View {
        let shown = at(entry)
        let view = VStack(alignment: .leading) { Text(entry.id).fontWeight(.medium); Text(shown.time).font(.caption) }
            .padding(4)
            .frame(width: width - 6, height: Double(entry.length) * quarter - 2, alignment: .topLeading)
            .background(.orange.opacity(moving?.id == entry.id ? 0.5 : 0.25), in: .rect(cornerRadius: 5))
            .contentShape(.rect)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(entry.id), \(shown.time)")
            .offset(x: Double(shown.day) * width + 3, y: Double(shown.start) * quarter)
        if entry.fixed { view } else {
            view.gesture(DragGesture(minimumDistance: 3, coordinateSpace: .global)
                .onChanged { moving = (entry.id, Int(($0.translation.width / width).rounded()), Int(($0.translation.height / quarter).rounded())) }
                .onEnded { _ in
                    if let place = entries.firstIndex(where: { $0.id == entry.id }) { entries[place] = at(entry) }
                    moving = nil
                })
        }
    }

    /// Where an entry shows: while it is dragged, already on the step it would snap to.
    private func at(_ entry: Entry) -> Entry {
        guard let moving, moving.id == entry.id else { return entry }
        var moved = entry
        moved.day = min(max(entry.day + moving.days, 0), Self.days.count - 1)
        moved.start = min(max(entry.start + moving.quarters, 0), 48 - entry.length)
        return moved
    }
}

/// Follows the mouse in a loop of its own, as many older controls of the Mac do.
private struct Dial: NSViewRepresentable {
    let turned: (Int) -> Void
    func makeNSView(context: Context) -> Face { Face() }
    func updateNSView(_ view: Face, context: Context) { view.turned = turned }

    final class Face: NSView {
        var turned: (Int) -> Void = { _ in }
        override func draw(_ dirtyRect: NSRect) { NSColor.systemGray.setFill(); NSBezierPath(ovalIn: bounds).fill() }
        override func isAccessibilityElement() -> Bool { true }
        override func accessibilityRole() -> NSAccessibility.Role? { .image }
        override func accessibilityLabel() -> String? { "Dial" }
        override func mouseDown(with event: NSEvent) {
            var steps = 0
            while let next = window?.nextEvent(matching: [.leftMouseDragged, .leftMouseUp]), next.type != .leftMouseUp {
                steps += 1
                turned(Int(next.locationInWindow.x - event.locationInWindow.x))
            }
            if steps < 5 { turned(-1) }
        }
    }
}
