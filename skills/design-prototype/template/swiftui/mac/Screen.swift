// Part of the design-prototype skill. What a walk finds in the windows of a Mac prototype:
// controls, rows and texts, by the names a person sees, and the areas that scroll.
import SwiftUI

nonisolated struct Node: @unchecked Sendable {
    static let mark = "prototype-page-"
    /// The same for a new component, where a page uses it.
    static let part = "prototype-new-"
    let object: AnyObject, window: NSWindow
    var role = "", label = "", title = "", id = "", value = "", placeholder = ""
    /// The text beside a control in a form.
    var beside = ""
    /// What a half of a stepper does.
    var verb = ""
    /// In screen coordinates, from the bottom left.
    var frame = CGRect.zero
    var enabled = true
    /// The scroll areas around it, from the outside in, and what they leave visible.
    var areas: [Area] = []
    var clip = CGRect.infinite
    /// Set for a row of a list or table.
    var row: (NSTableView, Int)?

    /// What a plain text says.
    var words: String { role == "AXStaticText" ? value : "" }
    var name: String { [label, title, words, placeholder, beside, id].first { !$0.isEmpty } ?? "" }
    /// All of it shows, or as much as there is room for.
    func fits(_ part: CGRect) -> Bool {
        let shown = frame.intersection(part)
        return !shown.isNull && shown.width >= min(frame.width, part.width) - 1 && shown.height >= min(frame.height, part.height) - 1
    }
    var visible: Bool { areas.isEmpty || fits(clip) }
    /// Some of it shows.
    var seen: Bool { !frame.intersection(clip).intersection(window.frame).isEmpty }

    /// Everything in the app's windows. SwiftUI's own nodes do not declare the accessibility protocol, so they are asked by name.
    @MainActor static func all(controls: Set<String>) -> [Node] {
        var all: [Node] = []
        var seen = Set<ObjectIdentifier>()
        func visit(_ object: AnyObject, _ around: Node, _ depth: Int) {
            guard depth < 80, seen.insert(ObjectIdentifier(object)).inserted else { return }
            var node = Node(object: object, window: around.window, areas: around.areas, clip: around.clip)
            if let scroll = object as? NSScrollView {
                let area = Area(scroll)
                node.areas.append(area)
                node.clip = node.clip.intersection(area.visible)
            }
            // Bars and their parts are no controls of the prototype.
            if object is NSScroller { return }
            node.role = text(object, "accessibilityRole")
            // Rows of a list only speak the older form of the protocol.
            guard !node.role.isEmpty, object.responds(to: NSSelectorFromString("accessibilityChildren")) else {
                for child in old(object, "AXChildren") as? [AnyObject] ?? [] { visit(child, node, depth + 1) }
                return
            }
            node.label = text(object, "accessibilityLabel")
            node.title = text(object, "accessibilityTitle")
            node.id = text(object, "accessibilityIdentifier")
            node.value = text(object, "accessibilityValue")
            node.placeholder = text(object, "accessibilityPlaceholderValue")
            node.frame = object.accessibilityFrame?() ?? .zero
            // A text view calls itself disabled, always.
            node.enabled = (object as? NSTextView)?.isEditable ?? object.isAccessibilityEnabled?() ?? true
            switch text(object, "accessibilitySubrole") {
            case "AXCloseButton": node.label = "Close window"
            // The two halves of a stepper have neither a name nor a state of their own.
            case "AXIncrementArrow": (node.verb, node.enabled) = ("Increase", around.enabled)
            case "AXDecrementArrow": (node.verb, node.enabled) = ("Decrease", around.enabled)
            default: break
            }
            all.append(node)
            let children = (object.accessibilityChildren?() ?? nil) ?? []
            if let table = object as? NSTableView {
                rows(of: table, children, node)
                headers(of: table, node)
            }
            for child in children { visit(child as AnyObject, node, depth + 1) }
        }
        /// A header sorts its table. It moves sideways with the rows, but not down, so only the part on show counts.
        /// Of one that is out of sight, the place among the rows is given: scrolling to it goes sideways only, and then it shows.
        func headers(of table: NSTableView, _ around: Node) {
            guard let header = table.headerView, !header.isHidden, header.frame.height > 1, let own = around.areas.last?.visible else { return }
            let outer = Array(around.areas.dropLast())
            for (at, column) in table.tableColumns.enumerated() where !column.isHidden && !column.title.isEmpty {
                let whole = around.window.convertToScreen(header.convert(header.headerRect(ofColumn: at), to: nil))
                let (left, right) = (max(whole.minX, own.minX), min(whole.maxX, own.maxX))
                let shows = right - left > 8
                var node = shows ? Node(object: column, window: around.window, areas: outer, clip: outer.reduce(.infinite) { $0.intersection($1.visible) }) : Node(object: column, window: around.window, areas: around.areas, clip: around.clip)
                (node.role, node.label, node.enabled) = ("AXButton", column.title, column.sortDescriptorPrototype != nil)
                node.frame = shows ? CGRect(x: left, y: whole.minY, width: right - left, height: whole.height) : CGRect(x: whole.minX, y: own.midY, width: whole.width, height: 1)
                all.append(node)
            }
        }
        func rows(of table: NSTableView, _ children: [Any], _ around: Node) {
            for (at, child) in children.prefix(table.numberOfRows).enumerated() {
                let (texts, ids) = words(in: child as AnyObject, 0)
                guard !texts.isEmpty else { continue }
                var node = Node(object: child as AnyObject, window: around.window, areas: around.areas, clip: around.clip)
                node.role = "AXRow"
                node.label = texts.joined(separator: ", ")
                node.id = ids.first ?? ""
                node.frame = around.window.convertToScreen(table.convert(table.rect(ofRow: at), to: nil))
                node.row = (table, at)
                all.append(node)
            }
        }
        for window in Desk.windows { visit(window, Node(object: window, window: window), 0) }
        name(menusInToolbarsOf: Desk.windows, in: &all)
        // In a form, a control's name is the text beside it, for the user too.
        return all.map { node in
            guard node.name.isEmpty || node.role == "AXTextField", controls.contains(node.role) else { return node }
            let beside = all.filter { $0.role == "AXStaticText" && $0.window === node.window && $0.frame.maxX <= node.frame.minX + 1 && abs($0.frame.midY - node.frame.midY) < 8 }.max { $0.frame.maxX < $1.frame.maxX }
            guard let beside, !beside.value.isEmpty else { return node }
            var named = node
            if node.verb.isEmpty { named.beside = beside.value } else { named.label = "\(node.verb) \(beside.value)" }
            return named
        }
    }

    /// A toolbar menu with only an icon: macOS 26 names it after the icon, such as "More" for the three dots.
    /// The toolbar itself still knows its text.
    @MainActor private static func name(menusInToolbarsOf windows: [NSWindow], in all: inout [Node]) {
        for window in windows {
            for item in window.toolbar?.items ?? [] {
                guard !item.label.isEmpty, let view = item.view, view.window === window else { continue }
                let frame = window.convertToScreen(view.convert(view.bounds, to: nil)).insetBy(dx: -1, dy: -1)
                let menus = all.indices.filter { ["AXMenuButton", "AXPopUpButton"].contains(all[$0].role) && all[$0].window === window && frame.contains(all[$0].frame) }
                if menus.count == 1 { all[menus[0]].label = item.label }
            }
        }
    }

    /// The texts inside a row, and its identifiers.
    @MainActor private static func words(in object: AnyObject, _ depth: Int) -> (texts: [String], ids: [String]) {
        guard depth < 12 else { return ([], []) }
        let id = text(object, "accessibilityIdentifier")
        let ids = id.isEmpty || id.hasPrefix(mark) || id.hasPrefix(part) ? [] : [id]
        // A text with a badge has its words in the label and the badge in the value.
        let label = text(object, "accessibilityLabel"), value = text(object, "accessibilityRole") == "AXStaticText" ? text(object, "accessibilityValue") : ""
        let own = [label, value == label ? "" : value].filter { !$0.isEmpty }
        if !own.isEmpty { return (own, ids) }
        let children = (object.accessibilityChildren?() ?? nil).flatMap { $0.isEmpty ? nil : $0 } ?? old(object, "AXChildren") as? [Any] ?? []
        return children.map { words(in: $0 as AnyObject, depth + 1) }.reduce(([], ids)) { ($0.0 + $1.texts, $0.1 + $1.ids) }
    }

    @MainActor private static func text(_ object: AnyObject, _ name: String) -> String {
        let selector = NSSelectorFromString(name)
        guard object.responds(to: selector), let value = object.perform(selector)?.takeUnretainedValue() else { return "" }
        return (value as? String) ?? (value as? NSAttributedString)?.string ?? (value as? NSNumber)?.stringValue ?? ""
    }

    @MainActor private static func old(_ object: AnyObject, _ attribute: String) -> Any? {
        let selector = NSSelectorFromString("accessibilityAttributeValue:")
        guard let object = object as? NSObject, object.responds(to: selector) else { return nil }
        return object.perform(selector, with: attribute)?.takeUnretainedValue()
    }
}

/// Something that scrolls: a ScrollView, a List, a Table, a Form or a TextEditor.
struct Area: @unchecked Sendable {
    let view: NSScrollView
    init(_ view: NSScrollView) { self.view = view }

    /// What lies over its edges: a toolbar, a sidebar, the header of a table.
    private var inset: NSEdgeInsets { view.contentView.contentInsets }

    /// What a person sees of it, in screen coordinates.
    var visible: CGRect {
        let (all, inset) = (view.bounds, self.inset)
        let top = view.isFlipped ? inset.top : inset.bottom
        let inner = CGRect(x: all.minX + inset.left, y: all.minY + top, width: max(0, all.width - inset.left - inset.right), height: max(0, all.height - inset.top - inset.bottom))
        guard let window = view.window else { return .zero }
        return window.convertToScreen(view.convert(inner, to: nil)).intersection(window.frame)
    }

    var position: CGPoint {
        get { view.contentView.bounds.origin }
        nonmutating set { view.contentView.scroll(to: newValue); view.reflectScrolledClipView(view.contentView) }
    }

    /// How far it can still go.
    func reach(_ direction: Walk.Direction) -> Double {
        guard let content = view.documentView?.frame else { return 0 }
        let (at, inset, size) = (position, self.inset, view.contentView.bounds.size)
        let far: Double = switch direction {
        case .up: at.y + inset.top - content.minY
        case .down: content.maxY + inset.bottom - (at.y + size.height)
        case .left: at.x + inset.left - content.minX
        case .right: content.maxX + inset.right - (at.x + size.width)
        }
        return far > 1 ? far : 0
    }

    /// Turns a wheel over it, as a real wheel would.
    func turn(_ direction: Walk.Direction, _ points: Double) {
        let far = Int32(min(points, reach(direction)).rounded(.up))
        let (x, y): (Int32, Int32) = switch direction { case .up: (0, far); case .down: (0, -far); case .left: (far, 0); case .right: (-far, 0) }
        guard let wheel = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: y, wheel2: x, wheel3: 0), let event = NSEvent(cgEvent: wheel) else { return }
        view.scrollWheel(with: event)
    }

    /// Scroll bars come and go by themselves, so the same page would give different pictures.
    static func hideBars() {
        func visit(_ view: NSView) {
            if let bar = view as? NSScroller, bar.scrollerStyle == .overlay { bar.alphaValue = 0 }
            view.subviews.forEach(visit)
        }
        for window in Desk.windows { if let root = window.contentView?.superview { visit(root) } }
    }
}

/// Keyboard shortcuts, from SwiftUI's names to events and to what a menu shows.
enum Keys {
    /// Keys that lie in the same place on every keyboard.
    private static let special: [Character: UInt16] = ["\r": 36, "\t": 48, " ": 49, "\u{8}": 51, "\u{7f}": 51, "\u{1b}": 53]
    private static nonisolated let names: [Character: String] = ["\r": "Return", "\t": "Tab", " ": "Space", "\u{8}": "Delete", "\u{7f}": "Delete", "\u{1b}": "Esc", "\u{f700}": "↑", "\u{f701}": "↓", "\u{f702}": "←", "\u{f703}": "→",
                                                                   "\u{f728}": "Forward Delete", "\u{f729}": "Home", "\u{f72b}": "End", "\u{f72c}": "Page Up", "\u{f72d}": "Page Down", "\u{f739}": "Clear"]

    static nonisolated func name(_ key: KeyEquivalent, _ modifiers: EventModifiers) -> String {
        [(EventModifiers.control, "⌃"), (.option, "⌥"), (.shift, "⇧"), (.command, "⌘")].filter { modifiers.contains($0.0) }.map(\.1).joined() + (names[key.character] ?? String(key.character).uppercased())
    }

    /// Made by macOS from the key itself. Menus compare more than the characters: with ones put together here,
    /// Shift-Command-Z found no Redo, or even undid.
    static func event(_ key: KeyEquivalent, _ modifiers: EventModifiers) -> NSEvent? {
        var flags: CGEventFlags = []
        for (from, to) in [(EventModifiers.control, CGEventFlags.maskControl), (.option, .maskAlternate), (.shift, .maskShift), (.command, .maskCommand)] where modifiers.contains(from) { flags.insert(to) }
        func press(_ code: UInt16, _ flags: CGEventFlags) -> NSEvent? {
            let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: true)
            event?.flags = flags
            // The codes of Shift and the like make another kind of event, without characters.
            return event.flatMap(NSEvent.init(cgEvent:)).flatMap { $0.type == .keyDown ? $0 : nil }
        }
        let wanted = String(key.character).lowercased()
        if let code = special[key.character] { return press(code, flags) }
        // Where a letter lies depends on the user's keyboard, and some signs, such as the plus, need Shift.
        // Arrows, Home, F1 and the like have characters of their own, and codes from 51, among those of the number pad.
        let codes: ClosedRange<UInt16> = ("\u{f700}"..."\u{f8ff}").contains(key.character) ? 51...127 : 0...50
        for more in [CGEventFlags(), .maskShift] {
            if let code = codes.first(where: { press($0, more)?.charactersIgnoringModifiers == wanted }) { return press(code, flags.union(more)) }
        }
        return nil
    }
}

nonisolated extension CGRect {
    var middle: CGPoint { CGPoint(x: midX, y: midY) }
    func distance(to other: CGRect) -> Double { hypot(midX - other.midX, midY - other.midY) }
}
