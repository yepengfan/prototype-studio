import SwiftUI

struct EventInspector: View {
    @Environment(Planner.self) private var planner
    @State private var alert = "15 minutes before"

    var body: some View {
        if let event = planner.events.first(where: { $0.id == planner.selected }) {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(event.title).font(.title3.bold())
                        Text("October \(event.day), \(event.time)").foregroundStyle(.secondary)
                    }
                }
                Section {
                    LabeledContent("Calendar", value: planner.source(event.source).name)
                    LabeledContent("Place", value: event.place.isEmpty ? "None" : event.place)
                    Picker("Alert", selection: $alert) {
                        ForEach(["None", "15 minutes before", "1 hour before"], id: \.self) { Text($0) }
                    }
                }
                if !event.notes.isEmpty { Section("Notes") { Text(event.notes) } }
                Section {
                    Button("Close details") { planner.inspecting = false }
                }
            }
            .formStyle(.grouped)
        } else {
            ContentUnavailableView("No event selected", systemImage: "calendar")
        }
    }
}
