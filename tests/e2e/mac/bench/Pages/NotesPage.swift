import SwiftUI

struct NotesPage: View {
    @State private var text = "First line"
    @State private var name = "Old name"
    @State private var saved = ""

    var body: some View {
        VStack(alignment: .leading) {
            TextField("Name", text: $name).onSubmit { saved = "Saved \(name)" }
            TextEditor(text: $text).accessibilityLabel("Note").frame(height: 120)
            Text(saved.isEmpty ? "Not saved" : saved)
            ScrollView(.horizontal) {
                HStack { ForEach(1...40, id: \.self) { at in Button("Swatch \(at)") { saved = "Swatch \(at) used" } } }.padding(.bottom, 12)
            }
            // Passed on its first line, and only there.
            Button("Hidden by nothing") { saved = "Reached" }.keyboardShortcut("k")
        }
        .padding()
        .navigationTitle("Notes")
        .prototypePage("notes")
    }
}
