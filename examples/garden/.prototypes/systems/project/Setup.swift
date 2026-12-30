import GardenKit
import SwiftUI

/// Wraps every page of every prototype that uses this design system. Give the
/// components what they expect here: a tint, a theme, demo models in the environment.
struct Setup<Content: View>: View {
    @State private var gardener = Gardener(name: "Robin", streak: 12)
    @ViewBuilder var content: Content

    var body: some View {
        content
            .environment(gardener)
            .tint(.leaf)
    }
}
