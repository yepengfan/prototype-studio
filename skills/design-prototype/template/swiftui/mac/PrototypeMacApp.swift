// Compiled into every Mac prototype. Runs it either as a normal app, or (with -walk-folder)
// unseen: below the wallpaper, never in front, never with the real pointer or keyboard.
import SwiftUI

@main
struct PrototypeApp: App {
    @NSApplicationDelegateAdaptor private var delegate: PrototypeDelegate
    init() { if Desk.walking { Desk.install() } }

    var body: some Scene {
        WindowGroup { Setup { Flow() }.environment(Planner.shared) }
        Windows()
    }
}

final class PrototypeDelegate: NSObject, NSApplicationDelegate {
    func applicationWillFinishLaunching(_ notification: Notification) {
        guard Desk.walking else { return }
        NSApp.setActivationPolicy(.accessory)
        if let dark = Desk.setting("walk-dark") { NSApp.appearance = NSAppearance(named: dark == "1" ? .darkAqua : .aqua) }
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        guard Desk.walking else { return }
        let walk = Walk()
        Thread { walk.run() }.start()
    }
}

enum Prototype {
    static let state = UserDefaults.standard.string(forKey: "prototype-state") ?? ""
}

extension View {
    func prototypePage(_ id: String) -> some View {
        background(alignment: .topLeading) { Color.clear.frame(width: 1, height: 1).accessibilityElement().accessibilityIdentifier("prototype-page-\(id)") }
    }
}

/// Keeps the app's windows where nobody sees them, and makes AppKit draw them as if the app were in front.
/// Replaces a few AppKit methods inside this process only. Nothing here ships in a product.
enum Desk {
    nonisolated static func setting(_ name: String) -> String? { UserDefaults.standard.string(forKey: name) }
    nonisolated static let walking = setting("walk-folder") != nil
    /// Below the wallpaper. The window server still draws the windows, so they can be captured.
    static let level = Int(CGWindowLevelForKey(.desktopWindow)) - 1
    /// The window that has the focus as far as the prototype is concerned.
    static weak var key: NSWindow?
    /// Menus the app wanted to open. They would take over the real pointer, so they are not opened.
    static var menu: NSMenu?
    static var log: [String] = []
    static weak var home: NSWindow?
    private static var placed = Set<Int>()
    static weak var tracked: NSMenu?

    private static func replace(_ type: AnyClass, _ name: String, _ make: (IMP) -> Any) {
        let selector = NSSelectorFromString(name)
        guard let method = class_getInstanceMethod(type, selector) else { return log.append("missing \(name)") }
        method_setImplementation(method, imp_implementationWithBlock(make(method_getImplementation(method))))
    }

    private static func active(_ window: NSWindow) -> Bool {
        guard let key else { return true }
        return window === key || window === key.sheetParent || window === key.parent || key === window.parent
    }

    static func install() {
        let window: AnyClass = NSWindow.self
        typealias SetLevel = @convention(c) (NSWindow, Selector, Int) -> Void
        replace(window, "setLevel:") { old in
            { (w: NSWindow, _: Int) in unsafeBitCast(old, to: SetLevel.self)(w, NSSelectorFromString("setLevel:"), level) } as @convention(block) (NSWindow, Int) -> Void
        }
        typealias Order = @convention(c) (NSWindow, Selector, Int, Int) -> Void
        replace(window, "orderWindow:relativeTo:") { old in
            { (w: NSWindow, place: Int, other: Int) in
                w.level = .normal
                unsafeBitCast(old, to: Order.self)(w, NSSelectorFromString("orderWindow:relativeTo:"), place, other)
            } as @convention(block) (NSWindow, Int, Int) -> Void
        }
        replace(window, "constrainFrameRect:toScreen:") { _ in { (_: NSWindow, frame: NSRect, _: NSScreen?) in frame } as @convention(block) (NSWindow, NSRect, NSScreen?) -> NSRect }
        for name in ["_hasActiveAppearance", "_hasKeyAppearance", "hasKeyAppearance", "hasMainAppearance", "isKeyWindow", "isMainWindow"] {
            replace(window, name) { _ in { (w: NSWindow) in active(w) } as @convention(block) (NSWindow) -> Bool }
        }
        replace(window, "_hasActiveAppearanceForStandardWindowButton:") { _ in { (w: NSWindow, _: Int) in active(w) } as @convention(block) (NSWindow, Int) -> Bool }
        // Always sharp, whatever display is connected.
        replace(window, "backingScaleFactor") { _ in { (_: NSWindow) in 2 } as @convention(block) (NSWindow) -> CGFloat }
        replace(NSScreen.self, "backingScaleFactor") { _ in { (_: NSScreen) in 2 } as @convention(block) (NSScreen) -> CGFloat }
        let app: AnyClass = NSApplication.self
        replace(app, "isActive") { _ in { (_: NSApplication) in true } as @convention(block) (NSApplication) -> Bool }
        for name in ["keyWindow", "mainWindow"] { replace(app, name) { _ in { (_: NSApplication) in key } as @convention(block) (NSApplication) -> NSWindow? } }
        for name in ["activateIgnoringOtherApps:"] { replace(app, name) { _ in { (_: NSApplication, _: Bool) in } as @convention(block) (NSApplication, Bool) -> Void } }
        replace(app, "activate") { _ in { (_: NSApplication) in } as @convention(block) (NSApplication) -> Void }

        if setting("walk-real-menu") != nil {
            NotificationCenter.default.addObserver(forName: NSMenu.didBeginTrackingNotification, object: nil, queue: nil) { note in MainActor.assumeIsolated { tracked = note.object as? NSMenu; log.append("tracking began") } }
        }
        // SwiftUI opens every Menu and Picker here. An open menu would track the real pointer, so it is
        // not opened; the walk shows a drawing of its items instead.
        if setting("walk-real-menu") == nil {
            let name = "_popUpMenuRelativeToRect:inView:width:flags:selectedItemIndexProvider:"
            replace(NSMenu.self, name) { _ in { (menu: NSMenu, _: NSRect, _: NSView?, _: Double, _: UInt, _: AnyObject?) in keep(menu, "button") } as @convention(block) (NSMenu, NSRect, NSView?, Double, UInt, AnyObject?) -> Void }
            // Anything that still reaches the lowest level is stopped as well.
            guard let lowest = NSClassFromString("NSCocoaMenuImpl") else { return log.append("missing NSCocoaMenuImpl") }
            replace(lowest, "popUpMenu:atLocation:width:view:selectedItemIndexProvider:font:positioningRect:flags:options:completionBlock:") { _ in
                { (_: NSObject, menu: NSMenu) in keep(menu, "lowest") } as @convention(block) (NSObject, NSMenu) -> Void
            }
        }
    }

    private static func keep(_ menu: NSMenu?, _ how: String) {
        guard let menu else { return log.append("menu \(how): unknown") }
        log.append("menu \(how): \(menu.items.map(\.title))")
        self.menu = menu
    }

    /// The windows on show, front first.
    static var windows: [NSWindow] { NSApp.orderedWindows.isEmpty ? shown : shown.sorted { rank($0) < rank($1) } }
    private static var shown: [NSWindow] { NSApp.windows.filter { $0.isVisible && $0.alphaValue > 0 && $0.frame.width > 1 } }
    private static func rank(_ window: NSWindow) -> Int { order.firstIndex(of: window.windowNumber) ?? .max }
    private static var order: [Int] { (NSWindow.windowNumbers(options: []) ?? []).map(\.intValue) }

    /// A popover shares the focus with the window it points at.
    static func isPopover(_ window: NSWindow) -> Bool { NSStringFromClass(Swift.type(of: window)).contains("Popover") }

    /// Gives the focus to the window in front, as clicking it would.
    static func refocus() {
        // A second window opens over the middle of the first, so both are in the picture.
        if let main = home {
            for window in windows where window !== main && window.styleMask.contains(.titled) && window.parent == nil && window.sheetParent == nil && !placed.contains(window.windowNumber) {
                placed.insert(window.windowNumber)
                window.setFrameOrigin(NSPoint(x: (main.frame.midX - window.frame.width / 2).rounded(), y: (main.frame.midY - window.frame.height / 2).rounded()))
            }
        }
        let front = windows.first { $0.canBecomeKey && !isPopover($0) }
        guard front !== key else { return }
        let old = key
        key = front
        if let old { old.resignKey(); old.resignMain() }
        if let front { front.becomeKey(); front.becomeMain() }
        // The title bar only looks again when it is told that the appearance changed.
        for window in windows {
            let set = NSSelectorFromString("_setHasActiveAppearance:")
            if window.responds(to: set) {
                typealias Set = @convention(c) (NSWindow, Selector, Bool) -> Void
                let call = unsafeBitCast(window.method(for: set), to: Set.self)
                call(window, set, active(window))
            } else { log.append("missing _setHasActiveAppearance:") }
            NotificationCenter.default.post(name: active(window) ? NSWindow.didBecomeMainNotification : NSWindow.didResignMainNotification, object: window)
            NotificationCenter.default.post(name: active(window) ? NSWindow.didBecomeKeyNotification : NSWindow.didResignKeyNotification, object: window)
            let changed = NSSelectorFromString("_windowChangedKeyState")
            func redraw(_ view: NSView) { if view.responds(to: changed) { view.perform(changed) }; view.needsDisplay = true; view.subviews.forEach(redraw) }
            if let frame = window.contentView?.superview { redraw(frame) }
        }
    }
}
