import Observation
import SwiftUI

/// The signed-in person and their watering streak.
@Observable
public final class Gardener {
    public var name: String
    public var streak: Int

    public init(name: String, streak: Int) {
        self.name = name
        self.streak = streak
    }
}

/// Greets the gardener. Reads `Gardener` from the environment.
public struct StreakBanner: View {
    @Environment(Gardener.self) private var gardener

    public init() {}

    public var body: some View {
        LabeledContent {
            Text("\(gardener.streak) days").fontWeight(.semibold).foregroundStyle(Color.leaf)
        } label: {
            Label {
                Text("\(gardener.name)'s streak")
            } icon: {
                Image(systemName: "flame.fill").foregroundStyle(.orange)
            }
        }
    }
}
