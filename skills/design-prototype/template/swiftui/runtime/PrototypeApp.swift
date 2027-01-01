// Part of the design-prototype skill, compiled into every SwiftUI prototype.
import SwiftUI

@main
struct PrototypeApp: App {
    /// Only the walk says so. Opened by a person, the app behaves as on an iPhone.
    private let walking = UserDefaults.standard.bool(forKey: "prototype-walk")

    init() {
        // The walk only needs the end of each animation, and waits for every one of them.
        if walking { UIView.setAnimationsEnabled(false) }
    }

    var body: some Scene {
        // The home indicator comes and goes by itself, so the same page would give different screenshots.
        WindowGroup { Setup { first }.persistentSystemOverlays(walking ? .hidden : .automatic) }
    }

    @ViewBuilder private var first: some View {
        #if PROTOTYPE_COMPONENTS
        if SampleSheet.wanted.isEmpty { Flow() } else { SampleSheet() }
        #else
        Flow()
        #endif
    }
}
