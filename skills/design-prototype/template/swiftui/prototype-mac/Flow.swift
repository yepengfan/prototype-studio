import SwiftUI

/// The main window. Other windows, and Settings, go into a file Windows.swift; see the guide.
struct Flow: View {
    var body: some View {
        NavigationStack {
            HomePage()
        }
    }
}
