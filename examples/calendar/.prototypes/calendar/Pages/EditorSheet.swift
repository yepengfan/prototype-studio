import SwiftUI

struct EditorSheet: View {
    @Environment(Planner.self) private var planner
    @Environment(\.dismiss) private var dismiss
    @FocusState private var titleFocused: Bool
    @State private var title = ""
    @State private var place = ""
    @State private var source = "work"
    @State private var allDay = false
    @State private var missing = false

    var body: some View {
        VStack(spacing: 0) {
            Form {
                Section("New event") {
                    TextField("Title", text: $title, prompt: Text("Event title")).focused($titleFocused)
                    if missing { Label("Enter a title.", systemImage: "exclamationmark.circle").foregroundStyle(.red) }
                    TextField("Place", text: $place, prompt: Text("Add a place"))
                }
                Section {
                    LabeledContent("Date", value: "October 16, 2026")
                    Toggle("All day", isOn: $allDay)
                    Picker("Calendar", selection: $source) {
                        ForEach(planner.sources) { Text($0.name).tag($0.id) }
                    }
                }
            }
            .formStyle(.grouped)
            HStack {
                Spacer()
                Button("Cancel", role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Save") { save() }.keyboardShortcut(.defaultAction)
            }
            .padding([.horizontal, .bottom], 20)
        }
        .frame(width: 420, height: 380)
        .onAppear { titleFocused = true }
        .prototypePage("editor")
    }

    private func save() {
        guard !title.isEmpty else { missing = true; return }
        let event = Event(id: "new", title: title, source: source, day: 16, start: 9, hours: 1, place: place)
        planner.events.append(event)
        dismiss()
    }
}
