import SwiftUI

struct SettingsPage: View {
    @Environment(Planner.self) private var planner
    @State private var sound = true
    @State private var badge = false
    @State private var name = "Robin Vale"

    var body: some View {
        @Bindable var planner = planner
        TabView {
            Tab("General", systemImage: "gearshape") {
                Form {
                    TextField("Your name", text: $name)
                    Toggle("Show weekends", isOn: $planner.showsWeekends)
                    Picker("Week starts on", selection: $planner.weekStartsMonday) {
                        Text("Monday").tag(true)
                        Text("Sunday").tag(false)
                    }
                    .pickerStyle(.radioGroup)
                }
                .padding(24)
            }
            Tab("Alerts", systemImage: "bell") {
                Form {
                    Toggle("Play a sound", isOn: $sound)
                    Toggle("Count on the app icon", isOn: $badge)
                }
                .padding(24)
            }
        }
        .frame(width: 440, height: 200)
        .prototypePage("settings")
    }
}
