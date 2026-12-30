import SwiftUI

public extension Color {
    /// The brand green, with its own value in dark mode.
    static let leaf = Color("Leaf", bundle: .module)
}

/// How urgently a plant needs water.
public enum Care: String, CaseIterable, Sendable {
    case today, soon, fine
}

/// Shows how urgently a plant needs water.
public struct CareTag: View {
    private let care: Care

    public init(_ care: Care) { self.care = care }

    public var body: some View {
        // Not a Label: a list gives its labels a wide gap meant for whole rows.
        HStack(spacing: 5) {
            Image(systemName: symbol)
            Text(title)
        }
        .font(.subheadline.weight(.medium))
        .foregroundStyle(care == .today ? Color.orange : care == .soon ? Color.secondary : Color.leaf)
        .accessibilityElement(children: .combine)
    }

    private var title: String {
        switch care {
        case .today: "Water today"
        case .soon: "Water soon"
        case .fine: "All good"
        }
    }

    private var symbol: String {
        switch care {
        case .today: "drop.fill"
        case .soon: "drop"
        case .fine: "checkmark.circle"
        }
    }
}
