import SwiftUI

struct PanelSamples: View {
    var body: some View {
        Sample("Usual") { Panel(title: "Filter") { _ in } }
        Sample("Long title") { Panel(title: "Filter by account, by month and by what is still open") { _ in } }
    }
}
