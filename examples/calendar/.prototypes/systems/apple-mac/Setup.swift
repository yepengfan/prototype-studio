import SwiftUI

/// Wraps every page of every prototype that uses this design system. Give the
/// components what they expect here: a tint, a theme, demo models in the environment.
struct Setup<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        content
    }
}
