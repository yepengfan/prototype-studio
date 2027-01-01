import SwiftUI

struct Flow: View {
    private static let hour = 60.0
    @State private var quarters = 4
    @State private var moved = 0
    @State private var count = 0
    private var stored: String { count == 0 ? "Nothing stored" : "Stored \(count)" }
    @State private var brushed = 0
    @State private var tools = ["Plane", "Chisel", "Mallet"]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Label").padding(12).background(.quaternary).draggable("label")
                Text("Box").padding(12).background(.quaternary).dropDestination(for: String.self) { items, _ in
                    // Late, as on a busy simulator. The walk must wait for it, and not drop a second one.
                    Task { try? await Task.sleep(for: .seconds(5)); count += items.count }
                    return true
                }
                Text(stored)
                // Takes no notice of the first drag, as when a busy simulator loses one.
                Text("Brush").padding(12).background(brushed > 1 ? .green : .gray).gesture(DragGesture().onEnded { _ in brushed += 1 })
            }
            HStack(alignment: .top) {
                VStack(spacing: 0) { ForEach(9..<13, id: \.self) { Text("\($0):00").frame(height: Self.hour, alignment: .top) } }
                ZStack(alignment: .topLeading) {
                    Color.clear
                    let at = min(max(quarters + moved, 0), 12)
                    Text("Varnish").padding(8).frame(maxWidth: .infinity, alignment: .leading).background(.orange.opacity(0.4))
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(String(format: "Varnish, %d:%02d", 9 + at / 4, at % 4 * 15))
                        .offset(y: Double(at) * Self.hour / 4)
                        .gesture(DragGesture(coordinateSpace: .global)
                            .onChanged { moved = Int(($0.translation.height / (Self.hour / 4)).rounded()) }
                            .onEnded { _ in (quarters, moved) = (at, 0) })
                }
            }
            .frame(height: 4 * Self.hour)
            Text("Order: \(tools.joined(separator: " "))")
            List { ForEach(tools, id: \.self) { Text($0) }.onMove { tools.move(fromOffsets: $0, toOffset: $1) } }
        }
        .padding()
        .prototypePage("shelf")
    }
}
