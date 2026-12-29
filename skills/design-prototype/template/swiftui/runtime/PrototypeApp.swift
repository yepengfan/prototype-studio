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

enum Prototype {
    /// The state the walk asked for with `walk.restart(state: "...")`, or "" for the normal flow.
    static let state = UserDefaults.standard.string(forKey: "prototype-state") ?? ""
}

extension View {
    /// Names a page with its id from prototype.json. Every page needs it: the walk
    /// reads it to know which page is showing. It draws nothing.
    func prototypePage(_ id: String) -> some View {
        background(alignment: .topLeading) { Color.clear.frame(width: 1, height: 1).accessibilityElement().accessibilityIdentifier("prototype-page-\(id)") }
    }
}
