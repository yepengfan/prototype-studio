// Part of the design-prototype skill, compiled into every SwiftUI prototype.
import SwiftUI

@main
struct PrototypeApp: App {
    // The walk only needs the end of each animation, and waits for every one of them.
    init() { UIView.setAnimationsEnabled(false) }

    var body: some Scene {
        // The home indicator comes and goes by itself, so the same page would give different screenshots.
        WindowGroup { Setup { Flow() }.persistentSystemOverlays(.hidden) }
    }
}
