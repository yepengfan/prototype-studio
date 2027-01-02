import SwiftUI

struct Flow: View {
    @State private var quarters = 4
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
            TimeBar(title: "Varnish", hours: 9..<13, start: quarters) { quarters = $0 }.newComponent("TimeBar")
            Text("Order: \(tools.joined(separator: " "))")
            List { ForEach(tools, id: \.self) { Text($0) }.onMove { tools.move(fromOffsets: $0, toOffset: $1) } }
        }
        .padding()
        .prototypePage("shelf")
    }
}
