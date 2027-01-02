// Part of the design-prototype skill. Keeps the windows of a walked Mac prototype where
// nobody sees them, and makes AppKit draw them as if the app were in front. For that it
// replaces a few AppKit methods, inside this process only. Nothing here ships in a product.
import SwiftUI

enum Desk {
    nonisolated static func setting(_ name: String) -> String? { UserDefaults.standard.string(forKey: name) }
    /// Points, written as in prototype.json: "1000x700".
    nonisolated static func size(_ name: String) -> CGSize? {
        let sides = (setting(name) ?? "").split(separator: "x").compactMap { Double($0) }
        return sides.count == 2 ? CGSize(width: sides[0], height: sides[1]) : nil
    }
    nonisolated static let walking = setting("walk-folder") != nil
    /// Below the wallpaper. The window server still draws the windows, so they can be captured.
    static let level = Int(CGWindowLevelForKey(.desktopWindow)) - 1
    /// The window that has the focus as far as the prototype is concerned.
    static weak var key: NSWindow?
    /// The prototype's first window.
    static weak var home: NSWindow?
    /// What the glass of a popover beside the window shows. No window of the prototype.
    static var ground: NSWindow?
    /// A menu the app wanted to open. It would follow the real pointer, so it is not opened.
    static var menu: NSMenu?
    /// Something that would leave the app and show on the user's screen. It was stopped.
    static var refused: String?
    /// A menu item that was clicked after its menu had changed, so nothing happened.
    static var lost: String?
    /// The app began a drag that macOS carries out: with a picture under the real pointer, above everything. It was stopped.
    static var carried = false
    /// A key that nothing in the window took. A real app would beep.
    static var unheard = false
    private static var placed = Set<Int>()

    // MARK: Methods that are replaced or called

    private static let looks = ["_hasActiveAppearance", "_hasKeyAppearance", "hasKeyAppearance", "hasMainAppearance", "isKeyWindow", "isMainWindow"]
    private static let popUp = "_popUpMenuRelativeToRect:inView:width:flags:selectedItemIndexProvider:"
    /// Its other parts have different names from one macOS to the next. Both begin with the menu itself.
    private static let lowestPopUp = "popUpMenu:atLocation:"
    /// Every drag that macOS would carry out begins in one of these classes, with one of these methods.
    private static let carriers = ["NSView", "NSWindow", "NSCoreDragManager"]
    private static let carrying = ["beginDraggingSession", "_beginDraggingSession", "beginTouchDraggingSession", "dragImage:", "dragFile:"]
    private static let firstClick = "acceptsFirstMouse:"
    private static let setActive = "_setHasActiveAppearance:"
    private static let changedKey = "_windowChangedKeyState"

    private static let listControls = "accessibilitySetEnhancedUserInterfaceAttribute:"

    /// Everything the walk relies on that a macOS update could take away, by class.
    private static let needed: [(String, [String])] = [
        ("NSWindow", ["setLevel:", "orderWindow:relativeTo:", "constrainFrameRect:toScreen:", "_hasActiveAppearanceForStandardWindowButton:", "backingScaleFactor", "toggleFullScreen:", "miniaturize:", setActive] + looks),
        ("NSResponder", ["noResponderFor:"]),
        ("NSView", [changedKey, firstClick, "beginDraggingSessionWithItems:event:source:"]),
        ("NSScreen", ["backingScaleFactor", "frame", "visibleFrame"]),
        ("NSApplication", ["isActive", "keyWindow", "mainWindow", "activateIgnoringOtherApps:", "activate", "hide:", "requestUserAttention:", listControls]),
        ("NSMenu", [popUp]),
        ("NSSavePanel", ["runModal", "beginWithCompletionHandler:", "beginSheetModalForWindow:completionHandler:"]),
        ("NSOpenPanel", ["runModal", "beginWithCompletionHandler:", "beginSheetModalForWindow:completionHandler:"]),
        ("NSWorkspace", ["openURL:", "openURL:configuration:completionHandler:"]),
        ("NSPrintOperation", ["runOperation", "runOperationModalForWindow:delegate:didRunSelector:contextInfo:"]),
        ("NSSharingServicePicker", ["showRelativeToRect:ofView:preferredEdge:"]),
    ]

    /// What this macOS lacks. With any of these gone, a window could show up on the user's screen or look wrong.
    private static var missing: [String] {
        needed.flatMap { name, methods -> [String] in
            guard let type = NSClassFromString(name) else { return ["the class \(name)"] }
            return methods.filter { class_getInstanceMethod(type, NSSelectorFromString($0)) == nil }.map { "\(name) \($0)" }
        } + (methods(of: "NSCocoaMenuImpl", [lowestPopUp]).isEmpty ? ["NSCocoaMenuImpl \(lowestPopUp)"] : []) + carriers.filter { methods(of: $0, carrying).isEmpty }.map { "\($0) \(carrying[0])" } + Pictures.missing
    }

    /// A class's methods whose names begin like this, with what they give back.
    private static func methods(of type: String, _ beginnings: [String]) -> [(name: String, givesObject: Bool)] {
        var count: UInt32 = 0
        guard let type = NSClassFromString(type), let list = class_copyMethodList(type, &count) else { return [] }
        defer { free(list) }
        return (0..<Int(count)).map { (NSStringFromSelector(method_getName(list[$0])), method_getTypeEncoding(list[$0]).map { $0[0] == UInt8(ascii: "@") } ?? false) }.filter { method in beginnings.contains { method.0.hasPrefix($0) } }
    }

    private static func replace(_ type: String, _ name: String, _ make: (IMP) -> Any) {
        guard let method = class_getInstanceMethod(NSClassFromString(type), NSSelectorFromString(name)) else { return }
        method_setImplementation(method, imp_implementationWithBlock(make(method_getImplementation(method))))
    }

    /// A crash is reported by the check. Without this, macOS would show its own dialog to the user.
    static func crashQuietly() {
        for reason in [SIGTRAP, SIGILL, SIGABRT, SIGSEGV, SIGBUS, SIGFPE] { signal(reason) { _ in _exit(70) } }
    }

    /// Before any window exists. Ends the app if something is missing.
    static func install() {
        let missing = missing + (Fence.putUp() ? [] : ["the function \(Fence.function), which keeps a walk off the network"])
        guard missing.isEmpty else { WalkResult.leave(["missing": missing]) }
        crashQuietly()

        typealias SetLevel = @convention(c) (NSWindow, Selector, Int) -> Void
        replace("NSWindow", "setLevel:") { old in
            { (window: NSWindow, _: Int) in unsafeBitCast(old, to: SetLevel.self)(window, NSSelectorFromString("setLevel:"), level) } as @convention(block) (NSWindow, Int) -> Void
        }
        typealias Order = @convention(c) (NSWindow, Selector, Int, Int) -> Void
        replace("NSWindow", "orderWindow:relativeTo:") { old in
            { (window: NSWindow, place: Int, other: Int) in
                window.level = .normal
                unsafeBitCast(old, to: Order.self)(window, NSSelectorFromString("orderWindow:relativeTo:"), place, other)
            } as @convention(block) (NSWindow, Int, Int) -> Void
        }
        replace("NSWindow", "constrainFrameRect:toScreen:") { _ in { (_: NSWindow, frame: NSRect, _: NSScreen?) in frame } as @convention(block) (NSWindow, NSRect, NSScreen?) -> NSRect }

        for name in looks { replace("NSWindow", name) { _ in { (window: NSWindow) in active(window) } as @convention(block) (NSWindow) -> Bool } }
        replace("NSWindow", "_hasActiveAppearanceForStandardWindowButton:") { _ in { (window: NSWindow, _: Int) in active(window) } as @convention(block) (NSWindow, Int) -> Bool }
        // Always sharp, whatever display is connected.
        replace("NSWindow", "backingScaleFactor") { _ in { (_: NSWindow) in 2 } as @convention(block) (NSWindow) -> CGFloat }
        replace("NSScreen", "backingScaleFactor") { _ in { (_: NSScreen) in 2 } as @convention(block) (NSScreen) -> CGFloat }
        // A window can be larger than the display. A popover would then open somewhere on the display, far from its button.
        typealias Frame = @convention(c) (NSScreen, Selector) -> CGRect
        for name in ["frame", "visibleFrame"] { replace("NSScreen", name) { old in
            { (screen: NSScreen) in
                let real = unsafeBitCast(old, to: Frame.self)(screen, NSSelectorFromString(name))
                return home.map { real.union($0.frame) } ?? real
            } as @convention(block) (NSScreen) -> CGRect
        } }
        replace("NSApplication", "isActive") { _ in { (_: NSApplication) in true } as @convention(block) (NSApplication) -> Bool }
        for name in ["keyWindow", "mainWindow"] { replace("NSApplication", name) { _ in { (_: NSApplication) in key } as @convention(block) (NSApplication) -> NSWindow? } }
        replace("NSApplication", "activateIgnoringOtherApps:") { _ in { (_: NSApplication, _: Bool) in } as @convention(block) (NSApplication, Bool) -> Void }
        replace("NSApplication", "activate") { _ in { (_: NSApplication) in } as @convention(block) (NSApplication) -> Void }
        replace("NSApplication", "requestUserAttention:") { _ in { (_: NSApplication, _: UInt) in 0 } as @convention(block) (NSApplication, UInt) -> Int }

        // SwiftUI opens every Menu and Picker with the first. Whatever else reaches the lowest level is stopped as well.
        replace("NSMenu", popUp) { _ in { (menu: NSMenu, _: NSRect, _: NSView?, _: Double, _: UInt, _: AnyObject?) in self.menu = menu } as @convention(block) (NSMenu, NSRect, NSView?, Double, UInt, AnyObject?) -> Void }
        for (name, _) in methods(of: "NSCocoaMenuImpl", [lowestPopUp]) { replace("NSCocoaMenuImpl", name) { _ in { (_: NSObject, menu: NSMenu) in self.menu = menu } as @convention(block) (NSObject, NSMenu) -> Void } }

        replace("NSResponder", "noResponderFor:") { _ in { (_: NSResponder) in unheard = true } as @convention(block) (NSResponder) -> Void }
        for carrier in carriers { for (name, givesObject) in methods(of: carrier, carrying) {
            // Whoever asked for a session gets one that never starts.
            if givesObject { replace(carrier, name) { _ in { (_: NSObject) in carried = true; return NSDraggingSession() } as @convention(block) (NSObject) -> NSDraggingSession } }
            else { replace(carrier, name) { _ in { (_: NSObject) in carried = true; return 0 } as @convention(block) (NSObject) -> Int } }
        } }

        refuseWhatLeavesTheApp()
    }

    /// To macOS every click here is the first into an app that is not in front, and most views leave that one to the
    /// window. Only controls take it. In front, where the prototype believes to be, all of them would.
    static func takeClicks(at place: CGPoint, in window: NSWindow) {
        guard let view = window.contentView?.superview?.hitTest(window.convertPoint(fromScreen: place)), let method = class_getInstanceMethod(object_getClass(view), NSSelectorFromString(firstClick)) else { return }
        method_setImplementation(method, imp_implementationWithBlock({ (_: NSObject, _: AnyObject?) in true } as @convention(block) (NSObject, AnyObject?) -> Bool))
    }

    /// macOS 26 builds the list of controls only when an assistive app is there. The walk is one.
    static func askForControls() { NSApp.perform(NSSelectorFromString(listControls), with: NSNumber(true)) }

    /// Panels, printing, the browser and full screen belong to the system, and would show on the user's screen.
    private static func refuseWhatLeavesTheApp() {
        typealias Answer = @convention(block) (Int) -> Void
        let cancel = NSApplication.ModalResponse.cancel.rawValue
        let panel = { (it: NSSavePanel) in it is NSOpenPanel ? "an open panel" : "a save panel" }
        for type in ["NSSavePanel", "NSOpenPanel"] {
            replace(type, "runModal") { _ in { (it: NSSavePanel) in refuse(panel(it)); return cancel } as @convention(block) (NSSavePanel) -> Int }
            replace(type, "beginWithCompletionHandler:") { _ in { (it: NSSavePanel, done: Answer?) in refuse(panel(it)); done?(cancel) } as @convention(block) (NSSavePanel, Answer?) -> Void }
            replace(type, "beginSheetModalForWindow:completionHandler:") { _ in { (it: NSSavePanel, _: NSWindow?, done: Answer?) in refuse(panel(it)); done?(cancel) } as @convention(block) (NSSavePanel, NSWindow?, Answer?) -> Void }
        }
        replace("NSWorkspace", "openURL:") { _ in { (_: NSWorkspace, _: NSURL?) in refuse("a link in another app"); return false } as @convention(block) (NSWorkspace, NSURL?) -> Bool }
        replace("NSWorkspace", "openURL:configuration:completionHandler:") { _ in { (_: NSWorkspace, _: NSURL?, _: AnyObject?, _: AnyObject?) in refuse("a link in another app") } as @convention(block) (NSWorkspace, NSURL?, AnyObject?, AnyObject?) -> Void }
        // By name: making a print operation to learn its private class could start a search for printers.
        for type in ["NSPrintOperation", "NSConcretePrintOperation"] {
            replace(type, "runOperation") { _ in { (_: NSPrintOperation) in refuse("the print panel"); return false } as @convention(block) (NSPrintOperation) -> Bool }
            replace(type, "runOperationModalForWindow:delegate:didRunSelector:contextInfo:") { _ in { (_: NSPrintOperation, _: NSWindow?) in refuse("the print panel") } as @convention(block) (NSPrintOperation, NSWindow?) -> Void }
        }
        replace("NSSharingServicePicker", "showRelativeToRect:ofView:preferredEdge:") { _ in { (_: NSSharingServicePicker) in refuse("the share menu") } as @convention(block) (NSSharingServicePicker) -> Void }
        replace("NSWindow", "toggleFullScreen:") { _ in { (_: NSWindow, _: AnyObject?) in refuse("full screen") } as @convention(block) (NSWindow, AnyObject?) -> Void }
        replace("NSWindow", "miniaturize:") { _ in { (_: NSWindow, _: AnyObject?) in refuse("the Dock, to put the window away") } as @convention(block) (NSWindow, AnyObject?) -> Void }
        replace("NSApplication", "hide:") { _ in { (_: NSApplication, _: AnyObject?) in refuse("nothing: it hides the app") } as @convention(block) (NSApplication, AnyObject?) -> Void }
        // Standard commands of the menu bar that reach further than this app.
        for (name, what) in [("hideOtherApplications:", "nothing: it hides the user's other apps"), ("unhideAllApplications:", "the user's other apps"), ("orderFrontCharacterPalette:", "the emoji panel"), ("startDictation:", "dictation")] {
            replace("NSApplication", name) { _ in { (_: NSApplication, _: AnyObject?) in refuse(what) } as @convention(block) (NSApplication, AnyObject?) -> Void }
        }
    }

    private static func refuse(_ what: String) { refused = refused ?? what }

    // MARK: Windows

    /// The windows on show, front first.
    static var windows: [NSWindow] {
        let order = (NSWindow.windowNumbers(options: []) ?? []).map(\.intValue)
        let rank = { (window: NSWindow) in order.firstIndex(of: window.windowNumber) ?? .max }
        return NSApp.windows.filter { $0 !== ground && $0.isVisible && $0.alphaValue > 0 && $0.frame.width > 1 }.sorted { rank($0) < rank($1) }
    }

    /// A popover shares the focus with the window it points at.
    static func isPopover(_ window: NSWindow) -> Bool { NSStringFromClass(Swift.type(of: window)).contains("Popover") }

    private static func active(_ window: NSWindow) -> Bool {
        guard let key else { return true }
        return inFront(window) || window === key.sheetParent
    }

    /// The window in front with its popovers, and not what lies behind, in another window or under a sheet.
    static func inFront(_ window: NSWindow) -> Bool {
        guard let key else { return false }
        return window === key || window.parent === key || (window === key.parent && window !== key.sheetParent)
    }

    /// Gives the focus to the window in front, as clicking it would.
    static func refocus() {
        let windows = windows
        // A second window opens over the middle of the first, so both are in the picture.
        if let home {
            for window in windows where window !== home && window.styleMask.contains(.titled) && window.parent == nil && window.sheetParent == nil && placed.insert(window.windowNumber).inserted {
                window.setFrameOrigin(NSPoint(x: (home.frame.midX - window.frame.width / 2).rounded(), y: (home.frame.midY - window.frame.height / 2).rounded()))
            }
        }
        let front = windows.first { $0.canBecomeKey && !isPopover($0) }
        guard front !== key else { return }
        let old = key
        key = front
        if let old { old.resignKey(); old.resignMain() }
        if let front { front.becomeKey(); front.becomeMain() }
        // The title bar only looks again when it is told that the appearance changed.
        typealias SetActive = @convention(c) (NSWindow, Selector, Bool) -> Void
        for window in windows {
            let set = NSSelectorFromString(setActive)
            unsafeBitCast(window.method(for: set), to: SetActive.self)(window, set, active(window))
            NotificationCenter.default.post(name: active(window) ? NSWindow.didBecomeMainNotification : NSWindow.didResignMainNotification, object: window)
            NotificationCenter.default.post(name: active(window) ? NSWindow.didBecomeKeyNotification : NSWindow.didResignKeyNotification, object: window)
            if let frame = window.contentView?.superview { redraw(frame) }
        }
    }

    private static func redraw(_ view: NSView) {
        view.perform(NSSelectorFromString(changedKey))
        view.needsDisplay = true
        view.subviews.forEach(redraw)
    }

    /// A window that is not where it should be, in plain words. The user could see it.
    static var exposed: String? {
        windows.first { $0.level.rawValue > level }.map { "The window \"\($0.title)\" did not stay below the wallpaper, so the walk was stopped at once." }
    }
}
