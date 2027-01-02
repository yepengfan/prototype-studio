// Part of the design-prototype skill, compiled into a SwiftUI prototype that brings new
// components. What their samples are written with, and the sheet that shows them for a picture.
import SwiftUI

extension View {
    /// Says that this is the new component of that name, where a page uses it. The walk reads it to know
    /// which pages show the component. It draws nothing, and stays out of the component's own folder.
    func newComponent(_ name: String) -> some View {
        background { Color.clear.accessibilityElement().accessibilityIdentifier("prototype-new-\(name)") }
    }
}

/// One case a new component has to handle, such as "Empty" or "Long text".
struct Sample<Content: View>: View {
    let title: String
    let content: Content

    init(_ title: String, @ViewBuilder content: () -> Content) { (self.title, self.content) = (title, content()) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.subheadline).foregroundStyle(.secondary)
            content
        }
    }
}

/// All samples of one component below each other, as high as they are. `-prototype-samples` names the component.
struct SampleSheet: View {
    static let wanted = UserDefaults.standard.string(forKey: "prototype-samples") ?? ""
    static let margin = 20.0
    @State private var height = 0.0
    @State private var part = 0

    private var samples: some View {
        VStack(alignment: .leading, spacing: 32) { NewComponents.samples(of: Self.wanted) }.padding(Self.margin)
    }

    #if os(macOS)
    /// For the walk: it makes the window as high as this, so nothing scrolls.
    static private(set) var height = 0.0
    /// Left out of the picture: the round corners of the window.
    static let edge = 24.0

    var body: some View {
        samples
            .frame(maxWidth: .infinity, alignment: .topLeading)
            .fixedSize(horizontal: false, vertical: true)
            .onGeometryChange(for: Double.self) { $0.size.height } action: { Self.height = $0 }
            .padding([.horizontal, .bottom], Self.edge)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(.background)
    }
    #else
    /// A screen shows a part of it. The walk asks for the next one and puts the pictures together.
    var body: some View {
        GeometryReader { room in
            let page = room.size.height
            samples
                .frame(width: room.size.width, alignment: .topLeading)
                .fixedSize(horizontal: false, vertical: true)
                .onGeometryChange(for: Double.self) { $0.size.height } action: { height = $0 }
                .offset(y: -Double(part) * page)
                .frame(width: room.size.width, height: page, alignment: .topLeading)
                .clipped()
                .overlay(alignment: .topLeading) {
                    if height > 0 {
                        Color.clear
                            .frame(height: max(1, min(page, height - Double(part) * page)))
                            .accessibilityElement()
                            .accessibilityIdentifier("prototype-samples-\(part + 1)-of-\(Int((height / page).rounded(.up)))")
                            .allowsHitTesting(false)
                    }
                }
        }
        .background(Color(.systemBackground))
        .statusBarHidden()
        .onAppear(perform: Self.listen)
        .onReceive(NotificationCenter.default.publisher(for: Self.next)) { _ in part += 1 }
    }

    private static let next = Notification.Name("local.design-prototype.next")

    /// The walk is another process, so it asks through the system.
    private static func listen() {
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, name, _, _ in
            guard let name else { return }
            NotificationCenter.default.post(name: Notification.Name(name.rawValue as String), object: nil)
        }, next.rawValue as CFString, nil, .deliverImmediately)
    }
    #endif
}
