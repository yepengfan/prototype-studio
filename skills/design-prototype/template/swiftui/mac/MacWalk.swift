// Part of the design-prototype skill. The walk of a Mac prototype, inside the app itself:
// every action uses a real control through real events of this app, and records a picture.
import SwiftUI

nonisolated struct WalkError: Error { let message: String; let file: String; let line: Int }
private nonisolated struct NextPart: Error {}

/// The helpers a Mac prototype's Walk.swift uses.
nonisolated final class Walk: @unchecked Sendable {
    /// "light-small", "dark-small", "light-large" or "dark-large".
    let set: String

    // MARK: Pages and states

    /// Wait for a page and record its picture. The id is the one in prototype.json.
    func page(_ id: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        guard wait({ self.marked().contains(id) }) else { throw fail("expected page \"\(id)\", but \(showing())", file, line) }
        name(id, nil)
    }

    /// Record the current picture as a state of a page, such as an open sheet or an error.
    func state(_ page: String, _ state: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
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
    }

    // MARK: Actions

    /// Click a control by the text it shows, its accessibility label or its identifier.
    func click(_ name: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        try press(control(name, file, line), file, line)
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

    /// Press a keyboard shortcut, written as in SwiftUI: `shortcut("n")` is Command-N,
    /// `shortcut("f", [.command, .shift])`, `shortcut(.escape, [])`.
    func shortcut(_ key: KeyEquivalent, _ modifiers: EventModifiers = .command, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        let text = Keys.name(key, modifiers)
        let used = on { () -> Bool in
            guard let window = Desk.key, let event = Keys.event(key, modifiers, window) else { return false }
            return window.performKeyEquivalent(with: event) || NSApp.mainMenu?.performKeyEquivalent(with: event) == true
        }
        guard used else { throw fail("nothing reacts to the shortcut \(text)", file, line) }
        try step(["kind": "shortcut", "label": text], file, line)
    }

    /// Type into a field, found by its label, placeholder or identifier. `replacing` empties
    /// it first; `submit` presses Return afterwards.
    func type(_ text: String, into field: String, replacing: Bool = false, submit: Bool = false, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        let node = try control(field, fields: true, file, line)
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

    // MARK: Checks

    /// Wait until a text is on the screen, or fail. Scrolls to it if needed.
    func see(_ text: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        let search = { self.named(text) }
        guard var found = find(search) else { throw fail("never saw \"\(text)\"", file, line) }
        // Prefer one that shows already.
        found = search().first { $0.visible } ?? found
        guard reveal(found, again: search) != nil else { throw fail("\"\(text)\" is there, but it cannot be scrolled into view", file, line) }
        refresh()
    }

    /// Wait until a text is no longer in the app, or fail.
    func gone(_ text: String, file: String = #filePath, line: Int = #line) throws {
        guard try begin(file, line) else { return }
        guard wait({ self.named(text).isEmpty }) else { throw fail("\"\(text)\" is still on the screen", file, line) }
        refresh()
    }

    // MARK: What a Mac walk cannot do, said by the compiler

    @available(*, unavailable, renamed: "click") func tap(_ name: String) throws {}
    @available(*, unavailable, message: "On the Mac, use scroll(.down) or scroll(to:)") func swipe(_ direction: Direction) throws {}
    @available(*, unavailable, message: "On the Mac, click what leads back, or use closeMenu() or shortcut(.escape, [])") func back() throws {}
    @available(*, unavailable, message: "A Mac walk cannot drag, so it cannot move a slider. The user can, with Open the app") func slide(_ name: String, to position: Double) throws {}
    @available(*, unavailable, message: "A Mac walk cannot drag. The user can, with Open the app") func drag(_ name: String, to target: String) throws {}
    @available(*, unavailable, message: "A Mac walk cannot hover. The user can, with Open the app") func hover(_ name: String) throws {}
    @available(*, unavailable, message: "A Mac walk cannot double-click. Offer the same action in a menu or with a button") func doubleClick(_ name: String) throws {}
    @available(*, unavailable, message: "A Mac walk has no other actions than click, menu, rightClick, type, shortcut and scroll") func other(_ text: String, _ action: () throws -> Void) throws {}

    // MARK: - Doing it

    nonisolated(unsafe) static var settles = true
    /// Where it is once it no longer moves: a click on something that is still scrolling or sliding in gets lost.
    private func settled(_ node: Node) -> Node {
        guard Self.settles else { return node }
        var (last, same) = (node, 0)
        for _ in 0..<40 where same < 2 {
            Thread.sleep(forTimeInterval: 0.05)
            guard let now = nodes().first(where: { $0.object === node.object }) else { return last }
            same = now.frame == last.frame ? same + 1 : 0
            last = now
        }
        return last
    }

    private func press(_ node: Node, _ file: String, _ line: Int) throws {
        let node = settled(node)
        if node.role == "AXSlider" { throw fail("\"\(node.name)\" is a slider, and a walk cannot drag. The user can move it with Open the app.", file, line) }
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
            guard on({ self.post(node, to: text) }) else { throw fail("\"\(node.name)\" is covered by something else", file, line) }
        } else {
            let look = { (when: String) in
                let now = self.nodes().first { $0.object === node.object }
                self.on { NSLog("PRESS %@ %@ clicked %@ now %@ hit %@ key %d first %@", when, node.name, "\(node.frame)", "\(now.map { "\($0.frame)" } ?? "gone")", "\(node.window.contentView?.superview?.hitTest(node.window.convertPoint(fromScreen: node.frame.middle)).map { "\(Swift.type(of: $0))" } ?? "nothing")", node.window === Desk.key ? 1 : 0, "\(node.window.firstResponder.map { "\(Swift.type(of: $0))" } ?? "none")") }
            }
            look("before")
            post(node.frame.middle, node.window)
            look("after")
            Thread.sleep(forTimeInterval: 0.3)
            look("later")
        }
        try step(["kind": "tap", "label": node.name, "frame": inCanvas(node.frame)], file, line)
        if on({ Desk.menu != nil }) { throw fail("\"\(node.name)\" opens a menu. Use walk.menu(\"\(node.name)\"), then click an item.", file, line) }
    }

    private var number = 0
    nonisolated(unsafe) static var pressTime = 0.06
    private func post(_ place: CGPoint, _ window: NSWindow) {
        on {
            if window !== Desk.key, window.canBecomeKey { window.orderFront(nil) }
            // Into this app's own queue, which a control that tracks the mouse reads as well.
            NSApp.postEvent(self.event(.leftMouseDown, place, window), atStart: false)
        }
        // As a finger does. Up at the same instant, SwiftUI on macOS 26 sometimes misses the click.
        Thread.sleep(forTimeInterval: Self.pressTime)
        on { NSApp.postEvent(self.event(.leftMouseUp, place, window), atStart: false) }
    }

    @MainActor private func event(_ type: NSEvent.EventType, _ place: CGPoint, _ window: NSWindow) -> NSEvent {
        if type == .leftMouseDown { number += 1 }
        return NSEvent.mouseEvent(with: type, location: window.convertPoint(fromScreen: place), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: number, clickCount: 1, pressure: type == .leftMouseDown ? 1 : 0)!
    }

    /// Since macOS 27, tables, their headers and text views wait for the real mouse before they accept a click
    /// from the queue, so they get it directly. False if something else lies over the place.
    @MainActor private func post(_ node: Node, to view: NSView) -> Bool {
        if node.window !== Desk.key, node.window.canBecomeKey { node.window.orderFront(nil) }
        let (down, up) = (event(.leftMouseDown, node.frame.middle, node.window), event(.leftMouseUp, node.frame.middle, node.window))
        guard let root = node.window.contentView?.superview, let hit = root.hitTest(down.locationInWindow), hit.isDescendant(of: view) else { return false }
        // What a window does with a click: first the focus, then the event.
        if view.acceptsFirstResponder { node.window.makeFirstResponder(view) }
        NSApp.postEvent(up, atStart: false)
        view.mouseDown(with: down)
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
            guard node.enabled else { return "is disabled" }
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
            record(key: "\(wanted).\(steps)+")
        }
        return node.visible ? node : nil
    }
    private var scrolled: Direction?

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

    private func control(_ name: String, fields: Bool = false, _ file: String, _ line: Int) throws -> Node {
        let shown = { self.nodes().filter { ((fields ? Self.fields : Self.controls).contains($0.role) || !fields && $0.row != nil) && $0.frame.width > 0 } }
        var several: [Node] = []
        let search = { () -> [Node] in
            let all = shown()
            let front = self.on { MenuDrawing.panel ?? Desk.key }
            several = []
            // The closest match wins: "Flow" means the button "Flow", not "Morning Flow". And a control wins over the row around it.
            let tests: [(Node) -> Bool] = [
                { [$0.label, $0.title, $0.id, $0.placeholder, $0.beside].contains { $0.caseInsensitiveCompare(name) == .orderedSame } },
                { [$0.label, $0.title].contains { $0.lowercased().hasPrefix(name.lowercased()) } },
                { [$0.label, $0.title].contains { $0.localizedCaseInsensitiveContains(name) } },
            ]
            for rows in [false, true] {
                for test in tests {
                    let matches = all.filter { ($0.row != nil) == rows && test($0) }
                    let own = matches.filter { $0.window === front }
                    let usable = own.isEmpty ? matches : own
                    guard !usable.isEmpty else { continue }
                    if Set(usable.map { NSStringFromRect($0.frame) }).count > 1 { several = usable }
                    return usable
                }
            }
            return []
        }
        guard let found = find(search) else {
            if named(name).contains(where: { $0.role == "AXStaticText" || $0.role == "AXImage" }) { throw fail("\"\(name)\" is on the screen, but it is not a real control. Use Button, Toggle, a list with a selection or another SwiftUI control instead of a tap gesture.", file, line) }
            let names = shown().map(\.name).filter { !$0.isEmpty }.prefix(60).map { "\"\($0)\"" }
            throw fail("no control named \"\(name)\". On the screen: \(names.isEmpty ? "no controls at all" : names.joined(separator: ", "))", file, line)
        }
        if several.count > 1 { throw fail("\"\(name)\" fits several controls: \(several.prefix(8).map { "\"\($0.name)\"" }.joined(separator: ", "))\(several.count > 8 ? " and \(several.count - 8) more" : ""). Use a longer text or an identifier.", file, line) }
        guard let visible = reveal(found, again: search) else {
            try hit(found, file, line)
            return found
        }
        return visible
    }

    // MARK: - Recording

    private var screens: [[String: Any]] = []
    private var steps = 0
    private var brightness = 0.0
    private var pictures: Pictures!
    /// Pages whose picture never came to rest.
    private var restless: Set<String> = []

    /// False while the walk skips to its own part.
    @discardableResult
    private func begin(_ file: String, _ line: Int) throws -> Bool {
        guard part == wanted else { return false }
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
        if let item = on({ Desk.lost }) { throw fail("the menu no longer has \"\(item)\"", file, line) }
        if let pictures, let problem = on({ pictures.problem }) { throw fail(problem, file, line) }
    }

    private func name(_ page: String, _ state: String?) {
        refresh()
        // The same moment can be both a page and a state; the second name gets its own screen.
        if let last = screens.last, last["named"] as? Bool == true, last["page"] as? String != page || last["state"] as? String != state {
            screens[screens.count - 1]["action"] = ["kind": "same", "label": ""]
            record(key: "\(wanted).\(steps)=")
        }
        screens[screens.count - 1]["page"] = page
        screens[screens.count - 1]["state"] = state
        screens[screens.count - 1]["named"] = true
    }

    private func step(_ action: [String: Any], _ file: String, _ line: Int) throws {
        screens[screens.count - 1]["action"] = action
        steps += 1
        record(key: "\(wanted).\(steps)")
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
                if image != nil { restless.insert(marked().first ?? "") }
                return image
            }
            last = bytes
            Thread.sleep(forTimeInterval: 0.08)
        }
    }

    private func inCanvas(_ frame: CGRect) -> [Double] {
        let canvas = on { pictures.canvas }
        let shown = frame.intersection(canvas)
        return [shown.minX - canvas.minX, canvas.maxY - shown.maxY, shown.width, shown.height].map { (Double($0) * 10).rounded() / 10 }
    }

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
    static func plan(_ set: String) -> [String] {
        let walk = Walk(planning: set)
        walk.part = 0
        try? PrototypeWalk.run(walk)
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
        return WalkError(message: message, file: file, line: line)
    }

    func run() {
        let limit = 180.0
        DispatchQueue.global().asyncAfter(deadline: .now() + limit) { WalkResult.leave(["error": ["message": "The walk did not end within \(Int(limit)) seconds. The app is probably stuck.", "crashed": true]]) }
        let size = (Desk.setting("walk-size") ?? "900x600").split(separator: "x").compactMap { Double($0) }
        /// Room around the window for its shadow, and for popovers that reach over its edge.
        let margin = 56.0
        var result: [String: Any] = [:]
        do {
            let first = { @MainActor in Desk.windows.first { $0.styleMask.contains(.titled) } }
            guard wait({ self.on { first() != nil } }, seconds: 30) else { throw WalkError(message: "the app opened no window", file: "", line: 0) }
            on {
                let window = first()!
                window.setFrame(CGRect(x: margin, y: NSScreen.screens[0].frame.maxY - margin - size[1], width: size[0], height: size[1]), display: true)
                Desk.home = window
            }
            Thread.sleep(forTimeInterval: 0.3)
            on {
                // A window with a minimum or a fixed size keeps that.
                self.pictures = Pictures(canvas: Desk.home!.frame.insetBy(dx: -margin, dy: -margin))
                if let actual = Desk.home?.frame.size, abs(actual.width - size[0]) > 1 || abs(actual.height - size[1]) > 1 { result["actual"] = [actual.width, actual.height] }
            }
            _ = wait({ !self.marked().isEmpty }, seconds: 3)
            record(key: "\(wanted).0")
            screens[0]["starts"] = true
            do { try PrototypeWalk.run(self) } catch is NextPart {}
            try alive("", 0)
        } catch let error as WalkError {
            result["error"] = ["message": error.message, "file": error.file, "line": error.line]
        } catch {
            result["error"] = ["message": "Walk.swift stopped with: \(error)"]
        }
        if let pictures { on { result["size"] = [pictures.canvas.width, pictures.canvas.height] } }
        result.merge(["brightness": brightness, "screens": screens, "restless": Array(restless)]) { $1 }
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
        let plan = Dictionary(uniqueKeysWithValues: sets.map { ($0, Walk.plan($0)) })
        try? JSONSerialization.data(withJSONObject: plan).write(to: URL(fileURLWithPath: file), options: .atomic)
        exit(0)
    }
}
