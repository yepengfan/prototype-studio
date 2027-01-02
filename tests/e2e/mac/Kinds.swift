import SwiftUI
import WidgetKit

@Observable @MainActor final class Tide { var high = true }

/// Works with and without a tide.
public struct OptionalPanel: View {
    @Environment(Tide.self) private var tide: Tide?
    public init() {}
    public var body: some View { Text(verbatim: tide?.high == true ? "High" : "Low") }
}

public struct TidePanel: View {
    @Environment(Tide.self) private var tide
    public init() {}
    public var body: some View { Text(verbatim: tide.high ? "High" : "Low") }
}

@Observable @MainActor public final class DockModel { public init() {} }
@Observable @MainActor public final class PhoneModel { public init() {} }

public struct DockPanel: View {
    #if os(macOS)
    @Environment(DockModel.self) private var dock
    #else
    @Environment(PhoneModel.self) private var phone
    #endif
    public init() {}
    public var body: some View { Text(verbatim: "Dock") }
}

public struct PriceLive: View {
    public init() {}
    public var body: some View { Text(verbatim: "Live") }
}

#if os(iOS)
import ActivityKit

public struct OnlyPhone: View {
    public init() {}
    public var body: some View { Text(verbatim: "Phone") }
}

struct PriceAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {}
}

struct PriceActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: PriceAttributes.self) { _ in
            PriceLive()
        } dynamicIsland: { _ in
            DynamicIsland { DynamicIslandExpandedRegion(.center) { PriceLive() } } compactLeading: {} compactTrailing: {} minimal: {}
        }
    }
}
#endif

struct PriceEntry: TimelineEntry { let date: Date }

struct PriceProvider: TimelineProvider {
    func placeholder(in context: Context) -> PriceEntry { PriceEntry(date: .distantPast) }
    func getSnapshot(in context: Context, completion: @escaping (PriceEntry) -> Void) { completion(placeholder(in: context)) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<PriceEntry>) -> Void) { completion(Timeline(entries: [], policy: .never)) }
}

public struct PriceWidget: Widget {
    public init() {}
    public var body: some WidgetConfiguration {
        StaticConfiguration(kind: "price", provider: PriceProvider()) { _ in PriceTag(price: 5) }
    }
}
