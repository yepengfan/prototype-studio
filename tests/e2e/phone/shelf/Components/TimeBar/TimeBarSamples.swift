import SwiftUI

/// Higher than one screen, so the picture is put together from several.
struct TimeBarSamples: View {
    var body: some View {
        Sample("In the morning") { bar("Varnish", 1) }
        Sample("At the end") { bar("Varnish", 12) }
        Sample("Long text") { bar("Varnish the oak table, the shelf and both chairs", 4) }
        Sample("A short day") { TimeBar(title: "Glue", hours: 14..<16, start: 2) { _ in } }
    }

    private func bar(_ title: String, _ start: Int) -> some View { TimeBar(title: title, hours: 9..<13, start: start) { _ in } }
}
