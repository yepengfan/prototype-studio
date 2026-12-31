import SwiftUI

struct NotesPage: View {
    @State private var text = "First line"
    @State private var name = "Old name"
    @State private var saved = ""
    @State private var chosen: String?
    @FocusState private var writing: Bool

    var body: some View {
        VStack(alignment: .leading) {
            TextField("Name", text: $name).onSubmit { saved = "Saved \(name)" }
            TextEditor(text: $text).accessibilityLabel("Note").frame(height: 120)
            Text(saved.isEmpty ? "Not saved" : saved)
            ScrollView(.horizontal) {
                HStack { ForEach(1...40, id: \.self) { at in Button("Swatch \(at)") { saved = "Swatch \(at) used" } } }.padding(.bottom, 12)
            }
            List(["Sketch", "Cut list", "Bill"], id: \.self, selection: $chosen) { Text($0) }
                .contextMenu(forSelectionType: String.self) { _ in } primaryAction: { saved = "Opened \($0.first ?? "")" }
                .onExitCommand { saved = "Left the list" }
                .frame(height: 90)
            Text(chosen ?? "No paper")
            Text("Stamp").padding(6).background(.quaternary).onTapGesture(count: 2) { saved = "Stamped" }
            Text(History.shared.last)
            // Passed on its first line, and only there.
            Button("Hidden by nothing") { saved = "Reached" }.keyboardShortcut("k")
        }
        .padding()
        .navigationTitle("Notes")
        .prototypePage("notes")
    }
}
