// Part of the design-prototype skill. The walk of a Mac prototype, inside the app itself:
// every action uses a real control through real events of this app, and records a picture.
import SwiftUI

/// `before`: the picture from before the walk scrolled to look for something, if it did.
nonisolated struct WalkError: Error { let message: String; let file: String; let line: Int; var before: String? }
private nonisolated struct NextPart: Error {}

/// The helpers a Mac prototype's Walk.swift uses.
nonisolated final class Walk: @unchecked Sendable {
    /// "light-small", "dark-small", "light-large", "dark-large", or with a size of prototype.json: "light-1000x700".
    let set: String
    /// "light" or "dark". A state that is only taken in light goes into: if walk.look == "light" { ... }
    var look: String { String(set.prefix { $0 != "-" }) }

    // MARK: Pages and states

    /// Wait for a page and record its picture. The id is the one in prototype.json.
    func page(_ id: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line, looking: true) else { return }
        guard wait({ self.marked().contains(id) }) else { throw fail("expected page \"\(id)\", but \(showing())", file, line) }
        name(id, nil)
    }

    /// Record the current picture as a state of a page, such as an open sheet or an error.
    func state(_ page: String, _ state: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line, looking: true) else { return }
        guard wait({ self.marked().contains(page) }) else { throw fail("state \"\(state)\" belongs to page \"\(page)\", but \(showing())", file, line) }
        name(page, state)
    }

    /// Start the app again from its first page, optionally with `Prototype.state` set.
    func restart(state: String = "", file: String = #filePath, line: Int = #line) throws {
        // Every restart is a new process. Each one runs a single part of the walk and skips the others.
        if part == wanted {
            try begin(file, line)
            throw NextPart()
        }
        part += 1
        plan.append(state)
        starts[line, default: 0] += 1
        if part == wanted { start = "\(line)#\(starts[line]!)" }
    }

    // MARK: Actions

    /// Click a control by the text it shows, its accessibility label or its identifier.
    func click(_ name: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        try press(control(name, file, line), file, line)
    }

    /// Double-click a row, a control or anything else with a name.
    func doubleClick(_ name: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        let node = try control(name, as: .anything, file, line)
        try hit(node, file, line)
        let before = settle()
        for clicks in 1...2 {
            if let (table, _) = node.row {
                guard on({ self.post(node, to: table, clicks: clicks) }) else { throw fail("the row \"\(node.name)\" is covered by something else", file, line) }
            } else {
                number += 1
                on { Desk.takeClicks(at: node.frame.middle, in: node.window) }
                for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] { send(type, node.frame.middle, node.window, clicks: clicks) }
            }
            drain()
        }
        try step(["kind": "doubleClick", "label": node.name], file, line)
        guard changed(since: before) else { throw fail("double-clicking \"\(node.name)\" changed nothing", file, line) }
    }

    /// Click a button that opens a menu. The menu shows as a drawing of its real items:
    /// `click` one of them next, or `closeMenu()`.
    func menu(_ name: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        let node = try control(name, file, line)
        try hit(node, file, line)
        on { Desk.menu = nil }
        post(node.frame.middle, node.window)
        try drawMenu(of: node, right: false, file, line)
        try step(["kind": "tap", "label": node.name, "frame": inCanvas(node.frame)], file, line)
    }

    /// Right-click any control or row, and show its context menu.
    func rightClick(_ name: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        let node = try control(name, file, line)
        try hit(node, file, line)
        on {
            // What AppKit does on a right click: ask the view under the pointer, then the views around it.
            Desk.menu = nil
            let place = node.window.convertPoint(fromScreen: node.frame.middle)
            guard let event = NSEvent.mouseEvent(with: .rightMouseDown, location: place, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: node.window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1), let root = node.window.contentView?.superview else { return }
            var view = root.hitTest(place)
            while let at = view, Desk.menu == nil { Desk.menu = at.menu(for: event); view = at.superview }
        }
        try drawMenu(of: node, right: true, file, line)
        try step(["kind": "rightClick", "label": node.name], file, line)
    }

    /// Close an open menu without choosing anything.
    func closeMenu(file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        guard on({ MenuDrawing.panel != nil }) else { throw fail("no menu is open", file, line) }
        on { MenuDrawing.close() }
        try step(["kind": "closeMenu", "label": ""], file, line)
    }

    /// Press a keyboard shortcut or a single key, written as in SwiftUI: `shortcut("n")` is Command-N,
    /// `shortcut("f", [.command, .shift])`, `shortcut(.escape, [])`, `shortcut(.downArrow, [])`.
    func shortcut(_ key: KeyEquivalent, _ modifiers: EventModifiers = .command, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        let text = Keys.name(key, modifiers)
        guard on({ Keys.event(key, modifiers) != nil }) else { throw fail("the keyboard of this Mac has no key for \(text). Use one that it has, or walk.type for text", file, line) }
        let used = on { () -> Bool in
            guard let window = Desk.key, let event = Keys.event(key, modifiers) else { return false }
            return window.performKeyEquivalent(with: event) || NSApp.mainMenu?.performKeyEquivalent(with: event) == true
        }
        if used { return try step(["kind": "shortcut", "label": text], file, line) }
        // No button and no menu item has it. Without Command it goes to what has the focus, as a real key does.
        guard !modifiers.contains(.command) else { throw fail("nothing reacts to the shortcut \(text)", file, line) }
        let before = settle()
        // A list can take the focus a moment after the click on it. A key that nobody got did nothing, so it may come again.
        let heard = wait({ self.on {
            Desk.unheard = false
            guard let window = Desk.key, let event = Keys.event(key, modifiers) else { return false }
            window.sendEvent(event)
            return !Desk.unheard
        } }, seconds: 2)
        try step(["kind": "shortcut", "label": text], file, line)
        guard heard else { throw fail("nothing reacts to the key \(text), because nothing has the focus. A list or a field needs it first: click it", file, line) }
        guard changed(since: before, seconds: 4) else { throw fail("nothing reacts to the key \(text): something has the focus, but nothing changed on the screen", file, line) }
    }

    /// Choose a command that the prototype put into the menu bar, by its name: `command("Mark as Paid")`. If two
    /// menus have one of that name, with its menu: `command("Entry > Mark as Paid")`. The menu bar stays closed.
    func command(_ name: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        let wanted = name.components(separatedBy: " > ").map { $0.lowercased() }
        var all: [MenuDrawing.Command] = []
        let search = { () -> [MenuDrawing.Command] in
            all = self.on { MenuDrawing.commands }
            return all.filter { $0.path.map { $0.lowercased() }.suffix(wanted.count) == wanted[...] }
        }
        guard wait({ !search().isEmpty }) else {
            let own = on { all.filter { $0.own }.map { "\"\($0.name)\"" } }
            throw fail("no command named \"\(name)\" in the menu bar. The prototype has: \(own.isEmpty ? "none. Commands go into Menus.swift" : own.joined(separator: ", "))", file, line)
        }
        let found = search()
        guard found.count == 1, let command = found.first else { throw fail("\"\(name)\" is in the menu bar \(found.count) times: \(found.map { "\"\($0.name)\"" }.joined(separator: ", ")). Write it with its menu.", file, line) }
        guard on({ command.own }) else { throw fail("\"\(command.name)\" is a command of macOS and not of the prototype, so a walk cannot choose it. The user can, with Open the app.", file, line) }
        guard on({ command.item.isEnabled }) else { throw fail("the command \"\(command.name)\" is disabled", file, line) }
        on { command.run() }
        try step(["kind": "command", "label": command.name], file, line)
    }

    /// Type into a field, found by its label, placeholder or identifier. `replacing` empties
    /// it first; `submit` presses Return afterwards.
    func type(_ text: String, into field: String, replacing: Bool = false, submit: Bool = false, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        let node = try control(field, as: .field, file, line)
        if !focused(node) { try press(node, file, line) }
        guard wait({ self.focused(node) }) else { throw fail("\"\(field)\" did not take the focus", file, line) }
        // Through the text system, as the keyboard does at the end of its way. Single key events lost
        // letters while SwiftUI was updating the field.
        on {
            guard let input = node.window.firstResponder as? NSTextView else { return }
            if replacing { input.selectAll(nil) }
            input.insertText(text, replacementRange: input.selectedRange())
        }
        guard wait({ text.isEmpty || self.nodes().contains { Self.fields.contains($0.role) && $0.value.contains(text) && ($0.object === node.object || $0.frame.intersects(node.frame.insetBy(dx: 4, dy: 4))) } }) else { throw fail("typed \"\(text)\" into \"\(field)\", but the field does not show it", file, line) }
        if submit { on { (node.window.firstResponder as? NSTextView)?.insertNewline(nil) } }
        try step(text.isEmpty ? ["kind": "clear", "label": node.name] : ["kind": "type", "label": text], file, line)
    }

    enum Direction: String { case up, down, left, right }

    /// Scroll by most of what is visible. `.down` shows what is further down. With `in`, the
    /// area around that text or control; otherwise the largest one that can scroll.
    func scroll(_ direction: Direction, in name: String? = nil, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        let area: Area
        if let name {
            guard wait({ self.named(name).contains { !$0.areas.isEmpty } }), let found = named(name).first(where: { !$0.areas.isEmpty })?.areas.last else { throw fail("nothing that scrolls contains \"\(name)\"", file, line) }
            area = found
        } else {
            guard let found = areas().first(where: { area in self.on { area.reach(direction) > 0 } }) ?? areas().first else { throw fail("nothing on the screen scrolls", file, line) }
            area = found
        }
        // In a large window everything can fit, so there is nothing to do. At the end of a long page it is a mistake.
        let back: Direction = switch direction { case .up: .down; case .down: .up; case .left: .right; case .right: .left }
        if on({ area.reach(direction) == 0 && area.reach(back) == 0 }) { return refresh() }
        guard on({ area.reach(direction) > 0 }) else { throw fail("this area cannot scroll further \(direction.rawValue)", file, line) }
        let far = on { (direction == .up || direction == .down ? area.visible.height : area.visible.width) * 0.8 }
        move(area, direction, far)
        try step(["kind": "scroll", "label": direction.rawValue], file, line)
    }

    /// Scroll until a text or a control is visible. `click` and `see` do this by themselves.
    func scroll(to name: String, file: String = #filePath, line: Int = #line) throws {
        try see(name, file: file, line: line)
    }

    /// Drag something onto something else. Both need a name, but they need not be controls. `hold` waits that many
    /// seconds before it moves, for a drag that begins with a long press. What follows in braces happens
    /// at the end of the way with the button still down: `{ try walk.state("week", "moving") }`.
    func drag(_ name: String, to target: String, hold: Double = 0, file: String = #filePath, line: Int = #line, during: (() throws -> Void)? = nil) throws {
        guard try begin(file, line) else { return }
        _ = try control(name, as: .anything, file, line)
        let goal = try control(target, as: .anything, file, line)
        // Showing the second can have moved the first.
        let node = try control(name, as: .anything, reveal: false, file, line)
        guard node.visible, goal.visible else { throw fail("\"\(name)\" and \"\(target)\" are not visible at the same time in this window, so one cannot be dragged to the other", file, line) }
        guard goal.window === node.window else { throw fail("\"\(name)\" and \"\(target)\" are in different windows, and a walk drags inside one window only", file, line) }
        try drag(node, to: goal.frame.middle, goal: goal.name, hold, during, file, line)
    }

    /// Drag something by a distance in points: to the right and down, or with minus to the left and up.
    /// `distance(from:to:)` measures one that fits every window size.
    func drag(_ name: String, by distance: CGSize, hold: Double = 0, file: String = #filePath, line: Int = #line, during: (() throws -> Void)? = nil) throws {
        guard try begin(file, line) else { return }
        let node = try control(name, as: .anything, file, line)
        try drag(node, to: CGPoint(x: node.frame.midX + distance.width, y: node.frame.midY - distance.height), goal: nil, hold, during, file, line)
    }

    /// How far it is from the middle of one thing to the middle of another, to the right and down.
    func distance(from: String, to: String, file: String = #filePath, line: Int = #line) throws -> CGSize {
        guard try begin(file, line, looking: true) else { return .zero }
        let (a, b) = (try control(from, as: .anything, reveal: false, file, line), try control(to, as: .anything, reveal: false, file, line))
        origins = []
        return CGSize(width: b.frame.midX - a.frame.midX, height: a.frame.midY - b.frame.midY)
    }

    // MARK: Checks

    /// Wait until a text is on the screen, or fail. Scrolls to it if needed.
    func see(_ text: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line, looking: true) else { return }
        let search = { self.named(text) }
        guard var found = find(search) else { throw fail("never saw \"\(text)\"", file, line) }
        // Prefer one that shows already.
        found = search().first { $0.visible } ?? found
        guard reveal(found, again: search) != nil else { throw fail("\"\(text)\" is there, but it cannot be scrolled into view", file, line) }
        origins = []
        refresh()
    }

    /// Wait until a text is no longer in the app, or fail.
    func gone(_ text: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line, looking: true) else { return }
        guard wait({ self.named(text).isEmpty }) else { throw fail("\"\(text)\" is still on the screen", file, line) }
        refresh()
    }

    // MARK: What a Mac walk cannot do, said by the compiler

    @available(*, unavailable, renamed: "click") func tap(_ name: String) throws {}
    @available(*, unavailable, message: "On the Mac, use scroll(.down) or scroll(to:)") func swipe(_ direction: Direction) throws {}
    @available(*, unavailable, message: "On the Mac, click what leads back, or use closeMenu() or shortcut(.escape, [])") func back() throws {}
    @available(*, unavailable, message: "A Mac walk cannot move a slider. The user can, with Open the app") func slide(_ name: String, to position: Double) throws {}
    @available(*, unavailable, message: "A Mac walk cannot hover. The user can, with Open the app") func hover(_ name: String) throws {}
    @available(*, unavailable, message: "A Mac walk has no other actions than click, doubleClick, menu, rightClick, command, drag, type, shortcut and scroll") func other(_ text: String, _ action: () throws -> Void) throws {}

    // MARK: - Doing it

    private func press(_ node: Node, _ file: String, _ line: Int) throws {
        if node.role == "AXSlider" { throw fail(Self.slider(node), file, line) }
        try hit(node, file, line)
        on { Desk.menu = nil }
        if let (table, row) = node.row {
            guard on({ self.post(node, to: table) }) else { throw fail("the row \"\(node.name)\" is covered by something else", file, line) }
            guard wait({ self.on { table.isRowSelected(row) } }, seconds: 1.5) else { throw fail("clicking the row \"\(node.name)\" does not select it. Give the list a selection, or put a Button or NavigationLink in the row.", file, line) }
        } else if let header = on({ (node.object as? NSTableColumn)?.tableView?.headerView }) {
            guard on({ self.post(node, to: header) }) else { throw fail("the header \"\(node.name)\" is covered by something else", file, line) }
        } else if node.role == "AXDisclosureTriangle" {
            try turn(node, file, line)
        } else if let text = node.object as? NSTextView {
            guard on({ self.focus(text, node) }) else { throw fail("\"\(node.name)\" is covered by something else", file, line) }
        } else {
            post(node.frame.middle, node.window)
        }
        try step(["kind": "tap", "label": node.name, "frame": inCanvas(node.frame)], file, line)
        if on({ Desk.menu != nil }) { throw fail("\"\(node.name)\" opens a menu. Use walk.menu(\"\(node.name)\"), then click an item.", file, line) }
    }

    /// True while a drag has the button down.
    private var holding = false

    private func drag(_ node: Node, to end: CGPoint, goal: String?, _ hold: Double, _ during: (() throws -> Void)?, _ file: String, _ line: Int) throws {
        if node.role == "AXSlider" { throw fail(Self.slider(node), file, line) }
        try hit(node, file, line)
        let start = node.frame.middle
        let problem: String? = on {
            guard node.window.frame.contains(end) else { return "ends outside the window, \(Int(end.x - start.x)) points to the right and \(Int(start.y - end.y)) down. Measure with distance(from:to:), so it fits every window size" }
            if let top = Desk.windows.first(where: { $0.frame.contains(end) }), top !== node.window { return "ends on another window" }
            return nil
        }
        if let problem { throw fail("the drag of \"\(node.name)\" \(problem)", file, line) }
        let before = settle()
        var action: [String: Any] = ["kind": "drag", "label": node.name, "frame": inCanvas(node.frame), "end": inCanvas(end)]
        if let goal { action["goal"] = goal }

        on { if node.window !== Desk.key, node.window.canBecomeKey { node.window.orderFront(nil) } }
        number += 1
        on { Desk.takeClicks(at: start, in: node.window) }
        send(.leftMouseDown, start, node.window)
        if hold > 0 { Thread.sleep(forTimeInterval: hold) }
        // As a hand would: many small moves, so that live feedback, snapping and what lies on the way take part.
        let moves = min(60, max(12, Int(hypot(end.x - start.x, end.y - start.y) / 6)))
        for i in 1...moves {
            let part = Double(i) / Double(moves)
            send(.leftMouseDragged, CGPoint(x: start.x + (end.x - start.x) * part, y: start.y + (end.y - start.y) * part), node.window)
        }
        // It stands still before it is let go, so nothing is thrown.
        Thread.sleep(forTimeInterval: 0.1)
        send(.leftMouseDragged, end, node.window)
        try alive(file, line)
        if let during {
            try step(action, file, line)
            holding = true
            try during()
            holding = false
            refresh()
            action = ["kind": "drop", "label": node.name]
        }
        send(.leftMouseUp, end, node.window)
        try step(action, file, line)
        guard changed(since: before) else { throw fail("dragging \"\(node.name)\" changed nothing. Either nothing there can be dragged, or the way was too short for it. A walk can drag what uses DragGesture.", file, line) }
    }

    /// Did the last step do anything? What comes a little late still belongs to its picture.
    private func changed(since before: CGImage?, seconds: Double = 1.5) -> Bool {
        guard let before else { return true }
        guard wait({ self.settle().map { !Pictures.same(before, $0) } ?? false }, seconds: seconds) else { return false }
        refresh()
        return true
    }

    /// How the app took the last press.
    @MainActor private final class Press { var begun = false, done = false }
    private var press: Press?

    /// Through the app's queue, a DragGesture of macOS 26 gets nothing. Handed over directly, one of macOS 27 misses
    /// the button going up when the mouse stood still for a second before.
    private static let queues = if #available(macOS 27, *) { true } else { false }

    /// One event of a drag or a double click. Handed over directly, some views keep the press until the button goes
    /// up, and take the rest from the queue themselves.
    private func send(_ type: NSEvent.EventType, _ place: CGPoint, _ window: NSWindow, clicks: Int = 1) {
        let kept = press
        let queue = Self.queues || type != .leftMouseDown && kept.map { press in on { !press.done } } ?? false
        let sent = on { Press() }
        on {
            guard let event = NSEvent.mouseEvent(with: type, location: window.convertPoint(fromScreen: place), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: number, clickCount: clicks, pressure: type == .leftMouseUp ? 0 : 1) else { return sent.begun = true }
            if queue { return NSApp.postEvent(event, atStart: false) }
            // Not from the main queue, which would stand still for as long as a view keeps the press.
            RunLoop.main.perform(inModes: [.common]) { MainActor.assumeIsolated { sent.begun = true; NSApp.sendEvent(event); sent.done = true } }
            CFRunLoopWakeUp(CFRunLoopGetMain())
        }
        if queue {
            drain()
            if type == .leftMouseUp, let kept { soon { kept.done } }
        } else {
            soon { sent.begun }
            if type == .leftMouseDown { press = sent }
        }
    }

    /// Waits until the app has taken all events. Under load they would pile up, and a drag would lose its steps.
    private func drain() {
        soon { NSApp.nextEvent(matching: [.leftMouseDown, .leftMouseDragged, .leftMouseUp], until: nil, inMode: .eventTracking, dequeue: false) == nil }
    }

    /// For what takes milliseconds.
    private func soon(_ test: @escaping @MainActor () -> Bool) {
        let end = Date().addingTimeInterval(2)
        repeat { Thread.sleep(forTimeInterval: 0.008) } while Date() < end && !on(test)
    }

    private static func slider(_ node: Node) -> String { "\"\(node.name)\" is a slider, and a walk cannot move one. The user can, with Open the app." }

    private var number = 0
    private func post(_ place: CGPoint, _ window: NSWindow, clicks: Int = 1) {
        on {
            if window !== Desk.key, window.canBecomeKey { window.orderFront(nil) }
            // Into this app's own queue: a control that tracks the mouse finds the button going up there.
            for event in self.events(place, window, clicks) { NSApp.postEvent(event, atStart: false) }
        }
    }

    /// `clicks` counts them as macOS does: the second of a double click is a 2.
    @MainActor private func events(_ place: CGPoint, _ window: NSWindow, _ clicks: Int) -> [NSEvent] {
        number += 1
        return [(NSEvent.EventType.leftMouseDown, Float(1)), (.leftMouseUp, 0)].compactMap { type, pressure in
            NSEvent.mouseEvent(with: type, location: window.convertPoint(fromScreen: place), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: number, clickCount: clicks, pressure: pressure)
        }
    }

    /// A text view gets the focus without a click, and the caret at the end. On macOS 26 a click from here leaves
    /// it waiting for the mouse, and the next click anywhere is lost.
    @MainActor private func focus(_ text: NSTextView, _ node: Node) -> Bool {
        let window = node.window
        if window !== Desk.key, window.canBecomeKey { window.orderFront(nil) }
        guard let root = window.contentView?.superview, let hit = root.hitTest(window.convertPoint(fromScreen: node.frame.middle)), hit.isDescendant(of: text) else { return false }
        text.setSelectedRange(NSRange(location: text.string.utf16.count, length: 0))
        return window.makeFirstResponder(text)
    }

    /// Since macOS 27, tables and their headers wait for the real mouse before they accept a click
    /// from the queue, so they get it directly. False if something else lies over the place.
    @MainActor private func post(_ node: Node, to view: NSView, clicks: Int = 1) -> Bool {
        if node.window !== Desk.key, node.window.canBecomeKey { node.window.orderFront(nil) }
        let events = events(node.frame.middle, node.window, clicks)
        guard let root = node.window.contentView?.superview, events.count == 2, let hit = root.hitTest(events[0].locationInWindow), hit.isDescendant(of: view) else { return false }
        // What a window does with a click: first the focus, then the event.
        if view.acceptsFirstResponder { node.window.makeFirstResponder(view) }
        NSApp.postEvent(events[1], atStart: false)
        view.mouseDown(with: events[0])
        return true
    }

    /// Only the small triangle reacts, not the text beside it, and nothing says where in the row it is.
    private func turn(_ node: Node, _ file: String, _ line: Int) throws {
        let turned = { self.nodes().first { $0.object === node.object }.map { $0.value != node.value } ?? true }
        for x in stride(from: node.frame.minX + 4, to: node.frame.maxX, by: 6) {
            post(CGPoint(x: x, y: node.frame.midY), node.window)
            if wait(turned, seconds: 0.25) { return }
        }
        guard wait(turned, seconds: 1) else { throw fail("clicking \"\(node.name)\" does not open or close it", file, line) }
    }

    private func drawMenu(of node: Node, right: Bool, _ file: String, _ line: Int) throws {
        guard wait({ self.on { Desk.menu != nil } }) else { throw fail("\"\(node.name)\" opened no menu", file, line) }
        on { MenuDrawing.show(Desk.menu!, at: right ? node.frame.middle : CGPoint(x: node.frame.minX, y: node.frame.minY - 4), on: node.window) }
    }

    /// Would a click there reach the control? Another window, a sheet or the edge of a scroll area would take it.
    private func hit(_ node: Node, _ file: String, _ line: Int) throws {
        let middle = node.frame.middle
        let problem: String? = on {
            // A drawing of AppKit that says nothing about it counts as disabled there.
            guard node.enabled || !Self.controls.contains(node.role) && node.row == nil else { return "is disabled" }
            if let top = Desk.windows.first(where: { $0.frame.contains(middle) }), top !== node.window { return "is covered by \(top.title.isEmpty ? "another window" : "the window \"\(top.title)\"")" }
            if node.window.attachedSheet != nil { return "is blocked by an open sheet" }
            guard node.window.frame.contains(middle) else { return "is outside its window" }
            guard node.clip.contains(middle) else { return "is scrolled out of view" }
            return nil
        }
        if let problem { throw fail("\"\(node.name)\" \(problem)", file, line) }
    }

    private func focused(_ node: Node) -> Bool {
        on {
            guard let view = node.window.firstResponder as? NSTextView else { return false }
            // Fields can touch each other, so most of it has to be inside.
            let (own, shared) = { ($0, $0.intersection(node.frame)) }(node.window.convertToScreen(view.convert(view.visibleRect, to: nil)))
            return !shared.isNull && shared.width * shared.height > 0.5 * min(own.width * own.height, node.frame.width * node.frame.height)
        }
    }

    // MARK: - Scrolling

    private func areas() -> [Area] {
        on {
            guard let window = MenuDrawing.panel ?? Desk.key, let root = window.contentView?.superview else { return [] }
            var found: [NSScrollView] = []
            @MainActor func visit(_ view: NSView) {
                if view.isHiddenOrHasHiddenAncestor { return }
                if let scroll = view as? NSScrollView { found.append(scroll) }
                view.subviews.forEach(visit)
            }
            visit(root)
            return found.map(Area.init).filter { $0.visible.width > 8 && $0.visible.height > 8 }.sorted { $0.visible.width * $0.visible.height > $1.visible.width * $1.visible.height }
        }
    }

    private func move(_ area: Area, _ direction: Direction, _ points: Double) {
        let before = on { area.position }
        if !origins.contains(where: { $0.area.view === area.view }) { origins.append((area, before)) }
        on { area.turn(direction, points) }
        // SwiftUI applies it with its next update.
        _ = wait({ self.on { area.position != before } }, seconds: 0.6)
        Thread.sleep(forTimeInterval: 0.05)
    }

    /// Wait for something to appear; then look further down, because long lists only create what is near the screen.
    private func find(_ search: () -> [Node]) -> Node? {
        if wait({ !search().isEmpty }, seconds: 1.5) { return search().first }
        for area in areas() {
            let start = on { area.position }
            for _ in 0..<60 {
                guard on({ area.reach(.down) > 0 }) else { break }
                move(area, .down, on { area.visible.height * 0.8 })
                if let found = search().first { return found }
            }
            on { area.position = start }
        }
        return wait({ !search().isEmpty }) ? search().first : nil
    }

    /// Scroll until all of it shows, or as much as fits. A step of its own, so the next frame fits its picture.
    private func reveal(_ node: Node, again: () -> [Node]) -> Node? {
        var node = node
        for _ in 0..<12 where !node.visible {
            // Areas can lie inside each other. The innermost that can move brings it closer.
            var moved = false
            for area in node.areas.reversed() where on({ !node.fits(area.visible) }) {
                let (all, before) = on { (area.visible, area.position) }
                // A little more than needed, so nothing sits right at the edge.
                let (part, seen) = (node.frame, all.insetBy(dx: 0, dy: min(8, all.height / 8)))
                var ways: [(Direction, Double)] = []
                if part.minY < all.minY - 1, part.maxY < all.maxY { ways.append((.down, min(seen.minY - part.minY, seen.maxY - part.maxY))) }
                if part.maxY > all.maxY + 1 { ways.append((.up, part.maxY - seen.maxY)) }
                if part.maxX > all.maxX + 1 { ways.append((.right, min(part.maxX - all.maxX, max(part.minX - all.minX, 1)))) }
                if part.minX < all.minX - 1, part.maxX < all.maxX { ways.append((.left, all.minX - part.minX)) }
                guard let (direction, points) = ways.first(where: { way in on { area.reach(way.0) > 0 } }) else { continue }
                move(area, direction, max(points, 1))
                guard on({ area.position != before }) else { continue }
                (moved, scrolled) = (true, direction)
                break
            }
            let now = again()
            guard moved, let next = now.first(where: { $0.object === node.object }) ?? now.min(by: { $0.frame.distance(to: node.frame) < $1.frame.distance(to: node.frame) }) else { break }
            node = next
        }
        if let direction = scrolled {
            scrolled = nil
            screens[screens.count - 1]["action"] = ["kind": "scroll", "label": direction.rawValue]
            record(key: key("+"))
        }
        return node.visible ? node : nil
    }
    private var scrolled: Direction?
    /// What the running step has scrolled so far, and where it was before.
    private var origins: [(area: Area, position: CGPoint)] = []

    // MARK: - Finding

    private static let controls: Set<String> = ["AXButton", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXMenuButton", "AXLink", "AXTextField", "AXTextArea", "AXSlider", "AXIncrementor", "AXDisclosureTriangle", "AXTab", "AXComboBox", "AXSwitch", "AXDateTimeArea", "AXColorWell"]
    private static let fields: Set<String> = ["AXTextField", "AXTextArea", "AXComboBox"]

    private func nodes() -> [Node] { on { Node.all(controls: Self.controls) } }

    /// Whatever shows this text, controls or not.
    private func named(_ text: String) -> [Node] {
        nodes().filter { [$0.label, $0.title, $0.value.isEmpty ? $0.placeholder : $0.value].contains { $0.localizedCaseInsensitiveContains(text) } && $0.role != "AXWindow" }
    }

    private func marked() -> [String] {
        let pages = nodes().filter { $0.id.hasPrefix(Node.mark) }
        // With several windows open, the page is the one of the window in front.
        let front = on { Desk.key }
        let own = pages.filter { $0.window === front }
        return (own.isEmpty ? pages : own).map { String($0.id.dropFirst(Node.mark.count)) }
    }

    private func showing() -> String {
        let pages = marked()
        return pages.isEmpty ? "no page with .prototypePage(...) is showing" : "the app shows \(pages.map { "\"\($0)\"" }.joined(separator: ", "))"
    }

    private enum Kind { case control, field, anything }

    private func control(_ name: String, as kind: Kind = .control, reveal shows: Bool = true, _ file: String, _ line: Int) throws -> Node {
        // Not the page or a window: whatever is dragged has a name of its own.
        let own = { (node: Node) in !node.name.isEmpty && !node.id.hasPrefix(Node.mark) && !node.id.hasPrefix(Node.part) && node.role != "AXWindow" }
        let rank = { (node: Node) in node.row != nil ? 1 : Self.controls.contains(node.role) ? 0 : 2 }
        let shown = { self.nodes().filter { node in
            guard node.frame.width > 0 else { return false }
            return switch kind {
            case .control: rank(node) < 2
            case .field: Self.fields.contains(node.role)
            case .anything: own(node)
            }
        } }
        var several: [Node] = []
        let search = { () -> [Node] in
            let all = shown()
            let front = self.on { MenuDrawing.panel ?? Desk.key }
            several = []
            // The closest match wins: "Flow" means the button "Flow", not "Morning Flow". And a control wins over the row around it.
            let tests: [(Node) -> Bool] = [
                { [$0.label, $0.title, $0.id, $0.placeholder, $0.beside, $0.words].contains { $0.caseInsensitiveCompare(name) == .orderedSame } },
                { [$0.label, $0.title, $0.words].contains { $0.lowercased().hasPrefix(name.lowercased()) } },
                { [$0.label, $0.title, $0.words].contains { $0.localizedCaseInsensitiveContains(name) } },
            ]
            // Among everything, the closest name counts first: the heading "Thu", not a button that mentions it.
            let order = kind == .anything ? tests.indices.flatMap { test in (0...2).map { ($0, test) } } : (0...1).flatMap { rank in tests.indices.map { (rank, $0) } }
            for (wanted, test) in order {
                let matches = all.filter { rank($0) == wanted && tests[test]($0) }
                let own = matches.filter { $0.window === front }
                let usable = own.isEmpty ? matches : own
                guard !usable.isEmpty else { continue }
                // A text inside a group of the same name is one thing: the group.
                if wanted == 2, let whole = usable.first(where: { whole in usable.allSatisfy { whole.frame.insetBy(dx: -1, dy: -1).contains($0.frame) } }) { return [whole] }
                if Set(usable.map { NSStringFromRect($0.frame) }).count > 1 { several = usable }
                return usable
            }
            return []
        }
        guard let found = find(search) else {
            if kind != .anything, named(name).contains(where: { $0.role == "AXStaticText" || $0.role == "AXImage" }) { throw fail("\"\(name)\" is on the screen, but it is not a real control. Use Button, Toggle, a list with a selection or another SwiftUI control instead of a tap gesture.", file, line) }
            // A field without a name is said too: leaving it out would read as if it were not there.
            let all = shown().filter { !$0.name.isEmpty || Self.fields.contains($0.role) }.prefix(60)
            let names = all.map { $0.name.isEmpty ? "a text field without a name\($0.value.isEmpty ? "" : ", showing \"\($0.value.replacingOccurrences(of: "\n", with: " ").prefix(40))\"")" : "\"\($0.name)\"" }
            let hint = kind != .anything && all.contains { $0.name.isEmpty } ? ". If it is the one without a name, add .accessibilityLabel(\"\(name)\") to it" : ""
            throw fail("\(kind == .anything ? "nothing" : kind == .field ? "no text field" : "no control") named \"\(name)\". \(names.isEmpty ? "There is none at all on the screen" : "On the screen: \(names.joined(separator: ", "))\(hint)")", file, line)
        }
        if several.count > 1 { throw fail("\"\(name)\" fits several controls: \(several.prefix(8).map { "\"\($0.name)\"" }.joined(separator: ", "))\(several.count > 8 ? " and \(several.count - 8) more" : ""). Use a longer text or an identifier.", file, line) }
        guard shows else { return found }
        guard let visible = reveal(found, again: search) else {
            try hit(found, file, line)
            return found
        }
        return visible
    }

    // MARK: - Recording

    private var screens: [[String: Any]] = []
    private var brightness = 0.0
    /// Per picture, how far it reaches beyond the window and its shadow.
    private var reaches: [String: [Double]] = [:]
    private var pictures: Pictures!
    /// Pages whose picture never came to rest.
    private var restless: Set<String> = []

    /// False while the walk skips to its own part.
    @discardableResult
    private func begin(_ file: String, _ line: Int, looking: Bool = false) throws -> Bool {
        guard part == wanted else { return false }
        self.line = line
        if holding, !looking { throw fail("the mouse button is still down here. During a drag, use only page, state, see, gone and distance.", file, line) }
        // If the app stops, this is where.
        try? JSONSerialization.data(withJSONObject: ["file": file, "line": line]).write(to: folder.appending(path: "place-\(wanted).json"))
        try alive(file, line)
        return true
    }

    /// Stops when the app tried to leave its windows, or when there is no true picture.
    private func alive(_ file: String, _ line: Int) throws {
        if let what = on({ Desk.refused }) {
            throw fail("this opens \(what), which belongs to macOS and not to the prototype, so a walk cannot show it. End this path one step earlier; the user can try it with Open the app.", file, line)
        }
        if on({ Desk.carried }) { throw fail("this begins a drag that macOS itself carries out, with the real pointer: .draggable, .onDrag, .onMove in a list, or an NSDraggingSession. A walk can only drag what uses DragGesture. End this path one step earlier; the user can try it with Open the app.", file, line) }
        if let item = on({ Desk.lost }) { throw fail("the menu no longer has \"\(item)\"", file, line) }
        if let pictures, let problem = on({ pictures.problem }) { throw fail(problem, file, line) }
    }

    private func name(_ page: String, _ state: String?) {
        refresh()
        // The same moment can be both a page and a state; the second name gets its own screen.
        if let last = screens.last, last["named"] as? Bool == true, last["page"] as? String != page || last["state"] as? String != state {
            screens[screens.count - 1]["action"] = ["kind": "same", "label": ""]
            record(key: key("="))
        }
        screens[screens.count - 1]["page"] = page
        screens[screens.count - 1]["state"] = state
        screens[screens.count - 1]["named"] = true
        let parts = nodes().filter { node in node.id.hasPrefix(Node.part) && node.seen && on { Desk.inFront(node.window) } }
        if !parts.isEmpty { screens[screens.count - 1]["shows"] = Array(Set(parts.map { String($0.id.dropFirst(Node.part.count)) })).sorted() }
    }

    // MARK: - New components

    /// The samples of one new component, in a window as high as they are. The picture is its content alone.
    private func samples(of name: String, width: Double, margin: Double) throws {
        #if PROTOTYPE_COMPONENTS
        guard wait({ self.on { SampleSheet.height } > 0 }) else { throw WalkError(message: "the samples of the new component \"\(name)\" did not show", file: "", line: 0) }
        let edge = SampleSheet.edge
        // A control can look another way at another width, and then it is not as high as before.
        var high = 0.0
        for _ in 0..<5 {
            let wanted = on { SampleSheet.height }
            guard wanted != high else { break }
            guard wanted <= 6000 else { throw WalkError(message: "the samples of the new component \"\(name)\" are \(Int(wanted)) points high. Show fewer, or give what scrolls a height: .frame(height: 400)", file: "", line: 0) }
            high = wanted
            on {
                let window = Desk.home!
                let bar = window.frame.height - window.contentLayoutRect.height
                window.setFrame(CGRect(x: margin, y: NSScreen.screens[0].frame.maxY - margin - high - edge - bar, width: width + 2 * edge, height: high + edge + bar), display: true)
            }
            Thread.sleep(forTimeInterval: 0.2)
        }
        let content = on { () -> CGRect in
            let window = Desk.home!
            self.pictures = Pictures(base: window.frame.insetBy(dx: -margin, dy: -margin))
            let inner = window.convertToScreen(window.contentLayoutRect)
            return CGRect(x: inner.minX + edge, y: inner.maxY - high, width: inner.width - 2 * edge, height: high)
        }
        let all = nodes().filter { Self.controls.contains($0.role) && content.contains($0.frame.middle) }
        let named = all.filter { !$0.name.isEmpty && $0.name != $0.id }.map { $0.frame.insetBy(dx: -1, dy: -1) }
        let nameless = all.filter { node in (node.name.isEmpty || node.name == node.id) && !named.contains { $0.contains(node.frame) } }.count
        if nameless > 0 { throw WalkError(message: "the samples of the new component \"\(name)\" have \(nameless == 1 ? "a control" : "\(nameless) controls") without a name, which VoiceOver cannot read. Add .accessibilityLabel(...)", file: "", line: 0) }
        let image = settle()
        try alive("", 0)
        let part = on { CGRect(x: content.minX - pictures.canvas.minX, y: pictures.canvas.maxY - content.maxY, width: content.width, height: content.height).applying(CGAffineTransform(scaleX: 2, y: 2)).integral }
        guard let picture = image?.cropping(to: part) else { throw WalkError(message: "macOS gave no picture of the samples of \"\(name)\"", file: "", line: 0) }
        let shot = "+\(name).png"
        Pictures.write(picture, to: folder.appending(path: shot))
        screens.append(["shot": shot, "page": "+\(name)", "key": "+\(name)", "named": true, "size": [content.width, content.height]])
        #endif
    }

    private func step(_ action: [String: Any], _ file: String, _ line: Int) throws {
        screens[screens.count - 1]["action"] = action
        ran[line, default: 0] += 1
        origins = []
        record(key: key())
        try alive(file, line)
    }

    /// What appears a little late belongs to the current screen.
    private func refresh() {
        if let shot = screens.last?["shot"] as? String { save(settle(), shot) }
    }

    private func record(key: String) {
        let shot = String(format: "%d-%03d.png", wanted, screens.count)
        save(settle(), shot)
        screens.append(["shot": shot, "page": marked().first ?? screens.last?["page"] ?? "", "key": key])
    }

    private func save(_ image: CGImage?, _ shot: String) {
        guard let image else { return }
        Pictures.write(image, to: folder.appending(path: shot))
        reaches[shot] = on { pictures.reach }
        if screens.isEmpty { brightness = Pictures.brightness(image) }
    }

    /// Waits until two pictures in a row are the same.
    private func settle() -> CGImage? {
        var last: Data?
        let end = Date().addingTimeInterval(4)
        while true {
            on { Desk.refocus(); Area.hideBars() }
            let image: CGImage? = on { self.pictures.take() }
            let bytes = image?.dataProvider?.data as Data?
            if bytes != nil, bytes == last { return image }
            if Date() > end {
                if image != nil { restless.insert(Desk.setting("prototype-samples").map { "+\($0)" } ?? marked().first ?? "") }
                return image
            }
            last = bytes
            Thread.sleep(forTimeInterval: 0.08)
        }
    }

    /// From the corner of what every picture shows. Left of it or above it, in a popover, it is less than 0.
    private func inCanvas(_ frame: CGRect) -> [Double] {
        let (base, canvas) = on { (pictures.base, pictures.canvas) }
        let shown = frame.intersection(canvas)
        return [shown.minX - base.minX, base.maxY - shown.maxY, shown.width, shown.height].map { (Double($0) * 10).rounded() / 10 }
    }

    private func inCanvas(_ place: CGPoint) -> [Double] {
        let base = on { pictures.base }
        return [place.x - base.minX, base.maxY - place.y].map { (Double($0) * 10).rounded() / 10 }
    }

    /// The same moment has the same name in every set, also when one of them leaves a path out: the line of the
    /// restart before it, the line of its step, and how often that line has run.
    private func key(_ more: String = "") -> String { "\(start)/\(line)#\(ran[line] ?? 0)\(more)" }
    private var line = 0
    private var ran: [Int: Int] = [:]
    private var start = "0"
    private var starts: [Int: Int] = [:]

    // MARK: - Running

    private let folder = URL(fileURLWithPath: Desk.setting("walk-folder") ?? "/dev/null")
    private let wanted: Int
    private var part = 0
    /// The states of all restarts, collected when no part is wanted, so the parts can run side by side.
    private var plan = [""]

    init() {
        set = Desk.setting("walk-set") ?? ""
        wanted = Int(Desk.setting("walk-part") ?? "") ?? 0
    }

    private init(planning set: String) { (self.set, wanted) = (set, -1) }

    /// The states the parts of the walk start with, without running any of it.
    /// A check that throws here hides every restart after it, so the error is not dropped.
    static func plan(_ set: String) throws -> [String] {
        let walk = Walk(planning: set)
        walk.part = 0
        try PrototypeWalk.run(walk)
        return walk.plan
    }

    @discardableResult
    private func on<T>(_ work: @MainActor () -> T) -> T {
        // The app's own main thread stays free to handle events, menus and sheets as always.
        withoutActuallyEscaping(work) { work in
            nonisolated(unsafe) var result: T?
            DispatchQueue.main.sync { MainActor.assumeIsolated { result = work() } }
            return result!
        }
    }

    private func wait(_ test: () -> Bool, seconds: Double = 6) -> Bool {
        let end = Date().addingTimeInterval(seconds)
        while true {
            on { Desk.refocus() }
            if test() { return true }
            if Date() > end { return false }
            Thread.sleep(forTimeInterval: 0.05)
        }
    }

    private func fail(_ message: String, _ file: String, _ line: Int) -> WalkError {
        let shot = "_failed-\(wanted).png"
        if let pictures, let image = on({ pictures.take() }) { Pictures.write(image, to: folder.appending(path: shot)) }
        return WalkError(message: message, file: file, line: line, before: beforeSearch())
    }

    /// Goes back to where the step began and takes a picture there. Only a step that fails pays for it. Nothing if
    /// the walk did not scroll, or went back by itself: then one picture says it all.
    private func beforeSearch() -> String? {
        let ends = on { origins.map { ($0.area, $0.area.position) } }
        let away = on { origins.contains { hypot($0.area.position.x - $0.position.x, $0.area.position.y - $0.position.y) > 1 } }
        defer { origins = [] }
        guard away, pictures != nil else { return nil }
        on { for origin in origins { origin.area.position = origin.position } }
        Thread.sleep(forTimeInterval: 0.1)
        let shot = "_before-\(wanted).png"
        let image = settle()
        if let image { Pictures.write(image, to: folder.appending(path: shot)) }
        on { for (area, position) in ends { area.position = position } }
        return image == nil ? nil : shot
    }

    func run() {
        let limit = 180.0
        DispatchQueue.global().asyncAfter(deadline: .now() + limit) { WalkResult.leave(["error": ["message": "The walk did not end within \(Int(limit)) seconds. The app is probably stuck.", "crashed": true]]) }
        let size = Desk.size("walk-size") ?? CGSize(width: 900, height: 600)
        /// Room around the window for its shadow. A picture with more around it grows; see Pictures.
        let margin = 56.0
        var result: [String: Any] = [:]
        do {
            let first = { @MainActor in Desk.windows.first { $0.styleMask.contains(.titled) } }
            guard wait({ self.on { first() != nil } }, seconds: 30) else { throw WalkError(message: "the app opened no window", file: "", line: 0) }
            on {
                let window = first()!
                window.setFrame(CGRect(x: margin, y: NSScreen.screens[0].frame.maxY - margin - size.height, width: size.width, height: size.height), display: true)
                Desk.home = window
            }
            Thread.sleep(forTimeInterval: 0.3)
            on {
                // A window with a minimum or a fixed size keeps that.
                self.pictures = Pictures(base: Desk.home!.frame.insetBy(dx: -margin, dy: -margin))
                if let actual = Desk.home?.frame.size, abs(actual.width - size.width) > 1 || abs(actual.height - size.height) > 1 { result["actual"] = [actual.width, actual.height] }
            }
            if let name = Desk.setting("prototype-samples") {
                try samples(of: name, width: size.width, margin: margin)
            } else {
                _ = wait({ !self.marked().isEmpty }, seconds: 3)
                record(key: key())
                screens[0]["starts"] = true
                do { try PrototypeWalk.run(self) } catch is NextPart {}
                try alive("", 0)
            }
        } catch let error as WalkError {
            result["error"] = ["message": error.message, "file": error.file, "line": error.line, "before": error.before ?? ""]
        } catch {
            result["error"] = ["message": "Walk.swift stopped with: \(error)"]
        }
        if let pictures { on { result["size"] = [pictures.base.width, pictures.base.height] } }
        result.merge(["brightness": brightness, "screens": screens, "reaches": reaches.filter { $1.contains { $0 > 0 } }, "restless": Array(restless)]) { $1 }
        WalkResult.leave(result)
    }
}

/// Walk.swift, called from one place.
private nonisolated enum PrototypeWalk {
    static func run(_ it: Walk) throws { try walk(it) }
}

nonisolated enum WalkResult {
    /// Writes the recording of this part and ends the app.
    static func leave(_ result: [String: Any]) -> Never {
        let file = URL(fileURLWithPath: Desk.setting("walk-folder") ?? "/dev/null").appending(path: "part-\(Desk.setting("walk-part") ?? "0").json")
        try? JSONSerialization.data(withJSONObject: result).write(to: file, options: .atomic)
        exit(0)
    }
}

nonisolated enum WalkPlan {
    /// How the walk splits into parts, for every set.
    static func write(to file: String) -> Never {
        let sets = (Desk.setting("walk-sets") ?? "").split(separator: ",").map(String.init)
        var plan: [String: Any] = [:]
        do { for set in sets { plan[set] = try Walk.plan(set) } } catch { plan = ["error": "\(error)"] }
        try? JSONSerialization.data(withJSONObject: plan).write(to: URL(fileURLWithPath: file), options: .atomic)
        exit(0)
    }
}
