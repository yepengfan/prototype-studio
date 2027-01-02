import SwiftUI

/// Shows only in popovers, which are windows of their own.
struct Panel: View {
    let title: String
    let onApply: (String) -> Void

    var body: some View {
        VStack(alignment: .leading) {
            Text(title).font(.headline)
            ForEach(1..<8) { Text("Line \($0) of this panel") }
            Button("Apply") { onApply(title) }
        }
        .padding()
        .frame(width: 260, alignment: .leading)
    }
}
