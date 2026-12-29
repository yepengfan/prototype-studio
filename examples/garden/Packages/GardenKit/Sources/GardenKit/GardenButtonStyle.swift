import SwiftUI

/// The app's main button: full width, in the brand green.
public struct GardenButtonStyle: ButtonStyle {
    public init() {}

    public func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .foregroundStyle(Color(.systemBackground))
            .frame(maxWidth: .infinity)
            .padding(.vertical, 14)
            .background(Color.leaf, in: .capsule)
            .opacity(configuration.isPressed ? 0.8 : 1)
    }
}
