import GardenKit
import SwiftUI

// The app itself. It is here to show why a prototype cannot use what lives in an
// app target: SettingsPage belongs to a module with its own @main.
@main
struct GardenApp: App {
    @State private var gardener = Gardener(name: "Robin", streak: 0)

    var body: some Scene {
        WindowGroup { SettingsPage().environment(gardener) }
    }
}

struct SettingsPage: View {
    @AppStorage("reminders") private var reminders = true

    var body: some View {
        Form {
            StreakBanner()
            Toggle("Remind me to water", isOn: $reminders)
        }
    }
}
