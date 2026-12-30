import SwiftUI
import UniformTypeIdentifiers

struct ToolsPage: View {
    @State private var done = "Nothing yet"
    @State private var asking = false
    @State private var confirming = false
    @State private var opening = false
    @State private var saving = false
    @State private var amount = 2
    @State private var level = 0.5
    @State private var open = false
    @State private var kind = "Oak"
    @Environment(\.openURL) private var openURL

    var body: some View {
        ScrollView {
            Form {
                Section("Result") { Text(done) }
                Section("Controls") {
                    Stepper("Amount \(amount)", value: $amount)
                    Slider(value: $level) { Text("Level") }
                    Picker("Wood", selection: $kind) { ForEach(["Oak", "Ash", "Elm"], id: \.self) { Text($0) } }
                    DisclosureGroup("More", isExpanded: $open) { Text("Hidden before") }
                    Text("Only a text").onTapGesture { done = "Tapped a text" }
                    Menu("Arrange") {
                        Button("By name") { done = "By name" }
                        Menu("By size") {
                            Button("Large first") { done = "Large first" }.keyboardShortcut("l", modifiers: [.command, .option])
                            Button("Small first") { done = "Small first" }
                        }
                    }
                }
                Section("Dialogs") {
                    Button("Empty the shelf") { asking = true }
                    Button("Choose a colour") { confirming = true }
                }
                Section("Leaves the app") {
                    Button("Import") { opening = true }
                    Button("Export") { saving = true }
                    Button("Website") { openURL(URL(string: "https://example.com")!) }
                    Button("Print") { NSPrintOperation(view: NSView()).run() }
                    Button("Full screen") { NSApp.keyWindow?.toggleFullScreen(nil) }
                    Button("Crash") { fatalError("on purpose") }
                }
            }
            .formStyle(.grouped)
        }
        .alert("Empty the shelf?", isPresented: $asking) {
            Button("Empty", role: .destructive) { done = "Shelf emptied" }
            Button("Cancel", role: .cancel) {}
        }
        .confirmationDialog("Which colour?", isPresented: $confirming) {
            Button("Moss") { done = "Moss chosen" }
        }
        .fileImporter(isPresented: $opening, allowedContentTypes: [.plainText]) { _ in }
        .fileExporter(isPresented: $saving, item: "text", contentTypes: [.plainText]) { _ in }
        .navigationTitle("Tools")
        .prototypePage("tools")
    }
}
