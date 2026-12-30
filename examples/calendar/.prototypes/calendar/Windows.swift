import SwiftUI

/// The windows next to the main one. Only a Mac prototype has this file.
struct Windows: Scene {
    var body: some Scene {
        Window("Totals", id: "totals") { Setup { TotalsPage() }.environment(Planner.shared) }
            .windowResizability(.contentSize)
        Settings { Setup { SettingsPage() }.environment(Planner.shared) }
    }
}
