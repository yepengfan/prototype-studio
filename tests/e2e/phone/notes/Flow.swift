import SwiftUI
import UserNotifications

struct Flow: View {
    @State private var sheet = false
    @State private var asking = false

    var body: some View {
        // A drawing that only looks like a button, and nothing that could move.
        if Prototype.state == "still" { Text("Nothing stored").onTapGesture { asking = true }.prototypePage("list") } else { notes }
    }

    private var notes: some View {
        NavigationStack {
            List {
                NavigationLink("Shopping") { EditorPage() }
                Button("Remove") { asking = true }
                Button("Share") { sheet = true }
                Menu("Sort") { Button("By name") {}; Button("By date") {} }
                Button("Remind me") { UNUserNotificationCenter.current().requestAuthorization(options: [.alert]) { _, _ in } }
                ForEach(1..<40) { Text("Note \($0)") }
            }
            .navigationTitle("Notes")
            .prototypePage("list")
        }
        .alert("Remove it?", isPresented: $asking) { Button("Remove it", role: .destructive) {} }
        .sheet(isPresented: $sheet) { Text("Shared with nobody").presentationDetents([.medium]) }
    }
}

struct EditorPage: View {
    @State private var title = "Shopping"
    @State private var text = "Bread and milk"
    @FocusState private var writing: Bool

    var body: some View {
        VStack {
            TextField("Title", text: $title).textFieldStyle(.roundedBorder).focused($writing).accessibilityLabel("Title")
            TextEditor(text: $text)
        }
        .padding()
        .navigationTitle("Editor")
        .onAppear { writing = true }
        .prototypePage("editor")
    }
}
