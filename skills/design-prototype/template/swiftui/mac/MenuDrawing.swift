// Part of the design-prototype skill. Shows the items of a real NSMenu in a window of its
// own. A real open menu follows the real pointer and takes the keyboard, so a walk must not
// open one. The items, their marks, shortcuts and actions are real; only the look is drawn.
import SwiftUI

enum MenuDrawing {
    private(set) static var panel: NSPanel?
    /// Its items lose their action when it goes away.
    private static var shown: NSMenu?

    /// `point` is the top left corner, in screen coordinates.
    static func show(_ menu: NSMenu, at point: CGPoint, on parent: NSWindow) {
        close()
        menu.delegate?.menuNeedsUpdate?(menu)
        menu.update()
        let content = NSHostingView(rootView: MenuList(items: menu.items.filter { !$0.isHidden }) { item in
            if let inner = item.submenu { return show(inner, at: CGPoint(x: point.x + 24, y: point.y - 24), on: parent) }
            close()
            // SwiftUI may have made the items anew in the meantime.
            guard let at = menu.items.firstIndex(of: item) ?? menu.items.firstIndex(where: { $0.title == item.title }) else { Desk.lost = item.title; return }
            menu.performActionForItem(at: at)
        })
        let size = content.fittingSize
        // A menu never leaves the screen; here, the window's own width stands for it.
        let left = min(point.x, max(parent.frame.maxX - size.width - 4, parent.frame.minX))
        let panel = NSPanel(contentRect: CGRect(x: left, y: point.y - size.height, width: size.width, height: size.height), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.isReleasedWhenClosed = false
        panel.contentView = content
        parent.addChildWindow(panel, ordered: .above)
        (self.panel, shown) = (panel, menu)
    }

    static func close() {
        guard let panel else { return }
        panel.parent?.removeChildWindow(panel)
        panel.orderOut(nil)
        self.panel = nil
    }
}

private struct MenuList: View {
    let items: [NSMenuItem]
    let choose: (NSMenuItem) -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let marked = items.contains { $0.state != .off }
        VStack(alignment: .leading, spacing: 0) {
            ForEach(items, id: \.self) { item in
                if item.isSeparatorItem {
                    Divider().padding(.horizontal, 10).padding(.vertical, 5)
                } else {
                    Button { choose(item) } label: {
                        HStack(spacing: 6) {
                            if marked { Image(systemName: "checkmark").font(.system(size: 11, weight: .semibold)).opacity(item.state == .off ? 0 : 1) }
                            if let image = item.image { Image(nsImage: image) }
                            Text(item.title)
                            Spacer(minLength: 24)
                            if !item.keyEquivalent.isEmpty { Text(shortcut(item)).foregroundStyle(.secondary) }
                            if item.hasSubmenu { Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)) }
                        }
                        .padding(.horizontal, 10)
                        .frame(height: 24)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .disabled(!item.isEnabled)
                    .accessibilityLabel(item.title)
                }
            }
        }
        .font(.system(size: 13))
        // As dark as in a real menu. On the material, `.primary` and the system's label colours turn grey.
        .foregroundStyle(scheme == .dark ? Color.white : Color.black.opacity(0.85))
        .padding(.vertical, 6)
        .fixedSize()
        .background(.regularMaterial, in: .rect(cornerRadius: 12))
        .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(.primary.opacity(0.12), lineWidth: 0.5) }
    }

    private func shortcut(_ item: NSMenuItem) -> String {
        let flags = item.keyEquivalentModifierMask
        var modifiers: EventModifiers = []
        for (from, to) in [(NSEvent.ModifierFlags.control, EventModifiers.control), (.option, .option), (.shift, .shift), (.command, .command)] where flags.contains(from) { modifiers.insert(to) }
        return Keys.name(KeyEquivalent(Character(item.keyEquivalent)), modifiers)
    }
}
