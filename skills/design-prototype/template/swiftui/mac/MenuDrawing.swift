// Shows the items of a real NSMenu in a window of its own. A real open menu follows the real
// pointer and takes the keyboard, so a walk must not open one. The items, their marks, their
// shortcuts and their actions are real; only the look is drawn.
import SwiftUI

enum MenuDrawing {
    private(set) static var panel: NSPanel?

    static func show(_ menu: NSMenu, below control: CGRect, on parent: NSWindow, pointer: Bool) {
        close()
        menu.delegate?.menuNeedsUpdate?(menu)
        menu.update()
        let content = NSHostingView(rootView: MenuList(items: menu.items.filter { !$0.isHidden }) { item in
            close()
            if let at = item.menu?.index(of: item) { item.menu?.performActionForItem(at: at) }
        })
        let size = content.fittingSize
        let start = pointer ? CGPoint(x: control.midX, y: control.midY) : CGPoint(x: control.minX, y: control.minY - 4)
        // A menu never leaves the screen; here, the window's own width stands for it.
        let left = min(start.x, max(parent.frame.maxX - size.width - 4, parent.frame.minX))
        let panel = NSPanel(contentRect: CGRect(x: left, y: start.y - size.height, width: size.width, height: size.height), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.isReleasedWhenClosed = false
        panel.contentView = content
        panel.setAccessibilityIdentifier("menu-drawing")
        parent.addChildWindow(panel, ordered: .above)
        self.panel = panel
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
                            if item.hasSubmenu { Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)) }
                        }
                        .padding(.horizontal, 10)
                        .frame(height: 24)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .disabled(!item.isEnabled)
                }
            }
        }
        .font(.system(size: 13))
        .padding(.vertical, 6)
        .fixedSize()
        .background(.regularMaterial, in: .rect(cornerRadius: 12))
        .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(.primary.opacity(0.12), lineWidth: 0.5) }
    }
}
