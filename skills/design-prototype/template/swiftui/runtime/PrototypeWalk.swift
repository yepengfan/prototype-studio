// Part of the design-prototype skill. Drives the app like a user and records,
// for every step, the screen, the control that was used and where it led.
import Accelerate
import XCTest

struct WalkError: Error {
    let message: String
    let file: String
    let line: Int
    var crashed = false
    /// The screen before the walk scrolled to look for something, if it did, as a PNG.
    var before: Data?
}

/// The helpers a prototype's Walk.swift uses. Each action waits for the screen to
/// settle, scrolls to the control if needed, and records a screenshot.
@MainActor
final class Walk {
    /// "light", "dark" or "large" (larger text), and for a further size of prototype.json with its name: "dark-375x667".
    let set: String
    /// "light", "dark" or "large", whatever the size. A state that is only taken in light goes into: if walk.look == "light" { ... }
    var look: String { String(set.prefix { $0 != "-" }) }
    /// The running app, for anything the helpers below do not cover.
    let app = XCUIApplication()

    // MARK: Pages and states

    /// Wait for a page and record its screen. The id is the one in prototype.json.
    func page(_ id: String, file: String = #filePath, line: Int = #line) throws {
        place = (file, line)
        guard arrive({ self.marked().contains(id) }) else {
            let shown = marked().map { "\"\($0)\"" }.joined(separator: ", ")
            throw fail("expected page \"\(id)\", but \(shown.isEmpty ? "no page with .prototypePage(...) is showing" : "the app shows \(shown)")", file, line)
        }
        try alive(file, line)
        try uncovered(file, line)
        current = id
        name(id, nil)
    }

    /// Record the current screen as a state of a page, such as an open sheet or an error.
    func state(_ page: String, _ state: String, file: String = #filePath, line: Int = #line) throws {
        try alive(file, line)
        let shown = marked()
        guard shown.contains(page) || shown.isEmpty && current == page else {
            throw fail("state \"\(state)\" belongs to page \"\(page)\", but the app shows \"\(shown.first ?? current)\"", file, line)
        }
        try uncovered(file, line)
        current = page
        name(page, state)
    }

    /// Start the app again from its first page, optionally with `Prototype.state` set.
    func restart(state: String = "", file: String = #filePath, line: Int = #line) throws {
        app.launchArguments = arguments + ["-prototype-state", state]
        app.launch()
        try alive(file, line)
        if !screens.isEmpty {
            starts[line, default: 0] += 1
            (start, ran) = ("\(line)#\(starts[line]!)", [:])
        }
        place.line = 0
        record(starts: true)
    }

    // MARK: Actions

    /// Tap a control by the text it shows, its accessibility label or its identifier.
    func tap(_ name: String, file: String = #filePath, line: Int = #line) throws {
        try tap(control(name, Self.controls, file, line), as: name, file, line)
    }

    /// Tap an element you looked up yourself, for example `walk.app.buttons.element(boundBy: 2)`.
    func tap(_ element: XCUIElement, file: String = #filePath, line: Int = #line) throws {
        guard wait(until: { element.exists }) else { throw fail("the element to tap does not exist: \(element)", file, line) }
        try tap(element, as: element.label.isEmpty ? element.identifier : element.label, file, line)
    }

    /// Go back with the navigation bar's back button.
    func back(file: String = #filePath, line: Int = #line) throws {
        let button = app.navigationBars.buttons["BackButton"].firstMatch
        try tap(button.exists ? button : app.navigationBars.buttons.firstMatch, as: "Back", file, line)
    }

    /// Type into a field, found by its placeholder, label or identifier. The field is tapped first.
    /// `replacing` empties it before typing; `submit` presses Return afterwards.
    func type(_ text: String, into field: String, replacing: Bool = false, submit: Bool = false, file: String = #filePath, line: Int = #line) throws {
        let element = try control(field, Self.fields, file, line)
        let focused = element.value(forKey: "hasKeyboardFocus") as? Bool ?? false
        if !focused { try tap(element, as: field, file, line) }
        let old = element.value as? String ?? ""
        let erase = replacing && old != element.placeholderValue ? String(repeating: XCUIKeyboardKey.delete.rawValue, count: old.count) : ""
        element.typeText(erase + text + (submit ? "\n" : ""))
        try step(text.isEmpty ? ["kind": "clear", "label": field] : ["kind": "type", "label": text], file, line)
    }

    enum Direction: String { case up, down, left, right }

    /// Swipe the screen, or one element. `.up` shows what is further down.
    func swipe(_ direction: Direction, on element: XCUIElement? = nil, file: String = #filePath, line: Int = #line) throws {
        let target = element ?? app
        switch direction {
        case .up: target.swipeUp(velocity: .slow)
        case .down: target.swipeDown(velocity: .slow)
        case .left: target.swipeLeft()
        case .right: target.swipeRight()
        }
        try step(["kind": "swipe", "label": direction.rawValue], file, line)
    }

    /// Drag something onto something else. Both need a name, but they need not be controls. `hold` waits that many
    /// seconds before it moves: `.draggable` and rows that can be moved begin with a long press.
    func drag(_ name: String, to target: String, hold: Double = 0, file: String = #filePath, line: Int = #line) throws {
        let start = try thing(name, file, line)
        let goal = try thing(target, file, line)
        guard start.isHittable, goal.isHittable else { throw fail("\"\(name)\" and \"\(target)\" are not visible at the same time on this screen, so one cannot be dragged to the other", file, line) }
        try drag(start, name, to: CGPoint(x: goal.frame.midX, y: goal.frame.midY), goal: target, hold, file, line)
    }

    /// Drag something by a distance in points: to the right and down, or with minus to the left and up.
    /// `distance(from:to:)` measures one that also fits larger text.
    func drag(_ name: String, by distance: CGSize, hold: Double = 0, file: String = #filePath, line: Int = #line) throws {
        let start = try thing(name, file, line)
        try drag(start, name, to: CGPoint(x: start.frame.midX + distance.width, y: start.frame.midY + distance.height), goal: nil, hold, file, line)
    }

    /// How far it is from the middle of one thing to the middle of another, to the right and down.
    func distance(from: String, to: String, file: String = #filePath, line: Int = #line) throws -> CGSize {
        let (a, b) = (try thing(from, reveal: false, file, line).frame, try thing(to, reveal: false, file, line).frame)
        searched = nil
        return CGSize(width: b.midX - a.midX, height: b.midY - a.midY)
    }

    /// Move a slider; 0 is the start and 1 the end.
    func slide(_ name: String, to position: Double, file: String = #filePath, line: Int = #line) throws {
        try control(name, [.slider], file, line).adjust(toNormalizedSliderPosition: position)
        try step(["kind": "other", "label": name], file, line)
    }

    /// Anything else, with a short text that tells the reviewer what happens:
    /// `try walk.other("Choose 10:30") { $0.pickerWheels.firstMatch.adjust(toPickerWheelValue: "10") }`
    func other(_ text: String, file: String = #filePath, line: Int = #line, _ action: (XCUIApplication) throws -> Void) throws {
        try action(app)
        try step(["kind": "other", "label": text], file, line)
    }

    // MARK: Checks

    /// Wait until a text is on the screen, or fail. Scrolls down to find it if needed.
    func see(_ text: String, file: String = #filePath, line: Int = #line) throws {
        place = (file, line)
        guard arrive({ self.showing(text) }, scrolling: true) else { throw fail("never saw \"\(text)\"", file, line) }
        searched = nil
    }

    /// Wait until a text is no longer on the screen, or fail.
    func gone(_ text: String, file: String = #filePath, line: Int = #line) throws {
        place = (file, line)
        guard arrive({ !self.showing(text) }) else { throw fail("\"\(text)\" is still on the screen", file, line) }
    }

    // MARK: - Finding controls

    /// What SwiftUI shows for its real controls. A drawing with a tap gesture is none of these.
    private static let controls: [XCUIElement.ElementType] = [
        .button, .switch, .toggle, .link, .cell, .tab, .menuItem, .menuButton, .popUpButton, .radioButton, .checkBox, .segmentedControl, .stepper, .slider, .picker, .pickerWheel, .datePicker,
        .disclosureTriangle, .colorWell, .key, .textField, .secureTextField, .searchField, .textView,
    ]
    private static let fields: [XCUIElement.ElementType] = [.textField, .secureTextField, .searchField, .textView]

    private func control(_ name: String, _ types: [XCUIElement.ElementType], _ file: String, _ line: Int) throws -> XCUIElement {
        place = (file, line)
        var found: XCUIElement?
        var several: [XCUIElement] = []
        let search = {
            let real = self.app.descendants(matching: .any).matching(NSPredicate(format: "elementType IN %@", types.map(\.rawValue)))
            // The closest match wins: "Flow" means the button "Flow", not "Morning Flow, 45 min".
            for format in ["label ==[c] %@ OR identifier == %@ OR placeholderValue ==[c] %@ OR title ==[c] %@", "label BEGINSWITH[c] %@ OR title BEGINSWITH[c] %@", "label CONTAINS[c] %@ OR value CONTAINS[c] %@"] {
                let count = format.components(separatedBy: "%@").count - 1
                let matches = real.matching(NSPredicate(format: format, argumentArray: Array(repeating: name, count: count))).allElementsBoundByIndex
                guard !matches.isEmpty else { continue }
                // A bar can hold a control twice while it changes size; one that can be tapped is meant.
                let usable = matches.count > 1 ? matches.filter(\.isHittable) : matches
                several = usable.count > 1 && Set(usable.map(\.label)).count > 1 ? usable : []
                found = usable.first ?? matches[0]
                return true
            }
            return false
        }
        guard wait(until: search, seconds: 1.5) || scrolled(to: search) || wait(until: search) || tappedAgain() && wait(until: search), let element = found else {
            let text = app.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@", name)).firstMatch
            if text.exists, types.count > Self.fields.count {
                throw fail("\"\(name)\" is on the screen, but it is not a real control. Use Button, NavigationLink, Toggle or another SwiftUI control instead of a tap gesture.", file, line)
            }
            throw fail("no \(types.count > Self.fields.count ? "control" : "text field") named \"\(name)\". \(visible(types, wanted: name))", file, line)
        }
        if !several.isEmpty { throw fail("\"\(name)\" fits several controls: \(several.map { "\"\($0.label)\"" }.joined(separator: ", ")). Use a longer text or an identifier.", file, line) }
        return element
    }

    /// Something to drag, or to drag onto: whatever has this name, a control or not.
    private func thing(_ name: String, reveal shows: Bool = true, _ file: String, _ line: Int) throws -> XCUIElement {
        place = (file, line)
        var found: XCUIElement?
        var several: [String] = []
        let search = {
            for format in ["label ==[c] %@ OR identifier == %@", "label BEGINSWITH[c] %@", "label CONTAINS[c] %@"] {
                let count = format.components(separatedBy: "%@").count - 1
                let named = NSPredicate(format: "elementType != %d AND NOT identifier BEGINSWITH 'prototype-page-' AND NOT identifier BEGINSWITH 'prototype-new-' AND (\(format))", argumentArray: [XCUIElement.ElementType.application.rawValue] + Array(repeating: name, count: count))
                let matches = self.app.descendants(matching: .any).matching(named).allElementsBoundByIndex.filter { !$0.frame.isEmpty }
                // A text inside a group of the same name is one thing: the group.
                guard let largest = matches.max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }) else { continue }
                let whole = largest.frame.insetBy(dx: -1, dy: -1)
                several = matches.allSatisfy { whole.contains($0.frame) } ? [] : matches.map(\.label)
                found = largest
                return true
            }
            return false
        }
        guard wait(until: search, seconds: 1.5) || scrolled(to: search) || wait(until: search), let element = found else { throw fail("nothing named \"\(name)\" is on the screen", file, line) }
        if !several.isEmpty { throw fail("\"\(name)\" fits several things: \(several.prefix(8).map { "\"\($0)\"" }.joined(separator: ", ")). Use a longer text or an identifier.", file, line) }
        if shows { try reveal(element, name, file, line) }
        return element
    }

    private func drag(_ element: XCUIElement, _ name: String, to end: CGPoint, goal: String?, _ hold: Double, _ file: String, _ line: Int) throws {
        let (frame, screen) = (element.frame, app.frame)
        guard screen.contains(end) else { throw fail("the drag of \"\(name)\" ends outside the screen, \(Int(end.x - frame.midX)) points to the right and \(Int(end.y - frame.midY)) down. Measure with distance(from:to:), so it fits every size.", file, line) }
        save(settle())
        let before = screens[screens.count - 1].pixels
        let at = { (point: CGPoint) in self.app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: point.x - screen.minX, dy: point.y - screen.minY)) }
        // It stands still before it is let go, so nothing is thrown.
        let press = { (longer: Double) in at(CGPoint(x: frame.midX, y: frame.midY)).press(forDuration: max(hold, 0.05) + longer, thenDragTo: at(end), withVelocity: .default, thenHoldForDuration: 0.2 + longer / 2) }
        press(0)
        let rounded = { (numbers: [CGFloat]) in numbers.map { ($0 * 10).rounded() / 10 } }
        var action: [String: Any] = ["kind": "drag", "label": name, "frame": rounded([frame.minX, frame.minY, frame.width, frame.height]), "end": rounded([end.x, end.y])]
        if let goal { action["goal"] = goal }
        try step(action, file, line)
        let changed = {
            self.save(self.settle())
            return !Self.alike(before, self.screens[self.screens.count - 1].pixels)
        }
        if changed() || wait(until: changed, seconds: 2) { return }
        // A busy simulator can lose a drag, or take longer to lift something than the hold lasts, so hold longer once
        // more. One without a hold stays without: with it, something else could be lifted. The last resort: a drop that
        // only lands late must not happen twice, or move another row.
        if wait(until: changed) { return }
        press(hold > 0 ? 2 : 0)
        if wait(until: changed) { return ignored.append(name) }
        throw fail("dragging \"\(name)\" changed nothing. Either nothing there can be dragged, the way was too short for it, or it needs a long press first: hold: 0.6", file, line)
    }

    /// Lists only create the rows near the screen, so look further down before giving up.
    private func scrolled(to search: () -> Bool) -> Bool {
        let start = thumbnail(searching: true)
        var swipes = 0
        while swipes < 6 {
            let before = thumbnail()
            app.swipeUp(velocity: .slow)
            settle()
            if search() {
                moved()
                return true
            }
            if same(before, thumbnail()) { break }
            swipes += 1
        }
        // Not further down. If the last tap was lost, it has to be repeated where it was.
        // Never further than that: one more swipe down would close a sheet or start a refresh.
        while idle != nil, swipes > 0, !same(start, thumbnail()) {
            let before = thumbnail()
            app.swipeDown(velocity: .slow)
            settle()
            if same(before, thumbnail()) { break }
            swipes -= 1
        }
        return false
    }

    /// What there is instead. One without a name is said too: leaving it out would read as if it were not there.
    private func visible(_ types: [XCUIElement.ElementType], wanted: String) -> String {
        let all = app.descendants(matching: .any).matching(NSPredicate(format: "elementType IN %@ AND elementType != %d", types.map(\.rawValue), XCUIElement.ElementType.key.rawValue)).allElementsBoundByIndex.prefix(40)
        var nameless = false
        let names = all.map { element -> String in
            if let name = [element.label, element.placeholderValue ?? "", element.identifier].first(where: { !$0.isEmpty }) { return "\"\(name)\"" }
            nameless = true
            let text = (element.value as? String ?? "").replacingOccurrences(of: "\n", with: " ")
            return (Self.fields.contains(element.elementType) ? "a text field" : "a control") + " without a name" + (text.isEmpty ? "" : ", showing \"\(text.prefix(40))\(text.count > 40 ? "..." : "")\"")
        }
        if names.isEmpty { return "There is none at all on the screen" }
        return "On the screen: \(names.joined(separator: ", "))" + (nameless ? ". If it is one of those without a name, add .accessibilityLabel(\"\(wanted)\") to it: a TextEditor has no placeholder, and a TextField for several lines does not say its own once it has text" : "")
    }

    private func tap(_ element: XCUIElement, as name: String, _ file: String, _ line: Int) throws {
        try reveal(element, name, file, line)
        let before = thumbnail()
        var action = try press(element, name, file, line)
        // A bar can cover a control while XCUITest still calls it tappable. A user would scroll it free.
        if !wait(until: { !self.same(before, self.thumbnail()) }, seconds: 1), scrolledFree(element) {
            moved()
            action = try press(element, name, file, line)
        }
        try step(action, file, line)
        idle = same(before, thumbnail()) ? (name, element, before) : nil
    }

    /// A busy simulator can lose a tap. The last resort, after waiting and scrolling: if the
    /// screen is still exactly as it was, tap once more, as a user would. An effect further
    /// down was found by then, so it is not repeated. The check reports the second tap.
    private func tappedAgain() -> Bool {
        guard let last = idle, same(last.before, thumbnail()), last.element.exists, last.element.isHittable else { return false }
        last.element.tap()
        guard wait(until: { !self.same(last.before, self.thumbnail()) }) else { return false }
        idle = nil
        ignored.append(last.name)
        save(settle())
        return true
    }

    /// Taps, and returns what to record about it.
    private func press(_ element: XCUIElement, _ name: String, _ file: String, _ line: Int) throws -> [String: Any] {
        let target = try real(element, name, file, line)
        let window = app.windows.firstMatch.frame.isEmpty ? app.frame : app.windows.firstMatch.frame
        let shown = target.frame.intersection(window)
        // In a form the switch element is the whole row; only the switch inside it reacts.
        let inner = target.elementType == .switch ? target.switches.firstMatch : target
        (inner.exists ? inner : target).tap()
        return ["kind": "tap", "label": name, "frame": [shown.minX, shown.minY, shown.width, shown.height].map { ($0 * 10).rounded() / 10 }]
    }

    /// Moves a control away from the edge where a bar may cover it. False if it does not scroll.
    private func scrolledFree(_ element: XCUIElement) -> Bool {
        guard element.exists else { return false }
        let old = element.frame
        let height = app.frame.height
        guard old.midY > height * 0.7 || old.midY < height * 0.25 else { return false }
        let down = old.midY < height * 0.25
        down ? app.swipeDown(velocity: .slow) : app.swipeUp(velocity: .slow)
        settle()
        return element.exists && element.isHittable && abs(element.frame.midY - old.midY) > 20
    }

    /// Larger text pushes controls off the screen, so scroll until it can be tapped.
    private func reveal(_ element: XCUIElement, _ name: String, _ file: String, _ line: Int) throws {
        if element.isHittable { return }
        for direction in [Direction.up, .down] {
            for _ in 0..<8 {
                let before = thumbnail(searching: true)
                direction == .up ? app.swipeUp(velocity: .slow) : app.swipeDown(velocity: .slow)
                settle()
                if element.exists && element.isHittable { return moved() }
                if same(before, thumbnail()) { break }
            }
        }
        throw fail("\"\(name)\" is there, but it cannot be tapped: it is covered, disabled or off the screen", file, line)
    }

    /// The control a tap reaches: the element itself, or the control that contains it.
    private func real(_ element: XCUIElement, _ name: String, _ file: String, _ line: Int) throws -> XCUIElement {
        if Self.controls.contains(element.elementType) { return element }
        let middle = CGPoint(x: element.frame.midX, y: element.frame.midY)
        let around = app.descendants(matching: .any).matching(NSPredicate(format: "elementType IN %@", Self.controls.map(\.rawValue))).allElementsBoundByIndex.filter { $0.frame.contains(middle) }
        guard let control = around.min(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }) else {
            throw fail("\"\(name)\" is not a real control. Use Button, NavigationLink, Toggle or another SwiftUI control instead of a tap gesture.", file, line)
        }
        return control
    }

    private func showing(_ text: String) -> Bool {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@ OR value CONTAINS[c] %@", text, text)).firstMatch.exists
    }

    // MARK: - Recording

    private struct Screen { var shot: String; var page: String; var state: String?; var named = false; var starts = false; var key: String; var action: [String: Any]?; var pixels: [UInt8] = []; var size: CGSize?; var shows: [String] = [] }
    private var screens: [Screen] = []
    private var current = ""
    /// The line of Walk.swift that is running.
    private var place = (file: "", line: 0)
    /// The last restart, and how often each line of a step and of a restart has run.
    private var start = "0"
    private var ran: [Int: Int] = [:]
    private var starts: [Int: Int] = [:]
    /// The last control that was tapped, if the screen stayed the same.
    private var idle: (name: String, element: XCUIElement, before: [UInt8])?
    /// The screen before the running step first scrolled to look for something.
    private var searched: CGImage?
    /// Controls that only reacted to a second tap.
    private var ignored: [String] = []
    private let folder: URL
    private let arguments: [String]
    private(set) var brightness = 0.0
    /// How often the appearance had to be set again before it took effect.
    var retries = 0

    /// The new components the prototype brings.
    private let components: [String]

    init(set: String, folder: URL, components: [String], arguments: [String]) {
        self.components = components
        self.set = set
        self.folder = folder
        self.arguments = arguments
    }

    private func marked() -> [String] {
        app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'prototype-page-'")).allElementsBoundByIndex.map { String($0.identifier.dropFirst("prototype-page-".count)) }
    }

    private func name(_ page: String, _ state: String?) {
        // The same moment can be both a page and a state; the second name gets its own screen.
        if let last = screens.last, last.named, last.page != page || last.state != state {
            screens[screens.count - 1].action = ["kind": "same", "label": ""]
            record(starts: false, key: key("="))
        }
        screens[screens.count - 1].page = page
        screens[screens.count - 1].state = state
        screens[screens.count - 1].named = true
        // Once per moment is enough, and every look at the app costs time.
        if look == "light", !components.isEmpty { screens[screens.count - 1].shows = components.filter(shows) }
    }

    /// Whether any part of a new component is on the screen.
    private func shows(_ component: String) -> Bool {
        app.descendants(matching: .any).matching(identifier: "prototype-new-\(component)").allElementsBoundByIndex.contains { !$0.frame.intersection(app.frame).isEmpty }
    }

    // MARK: - New components

    /// The samples of every new component, each as one picture from top to bottom.
    func samples() throws {
        for name in components {
            app.launchArguments = arguments + ["-prototype-samples", name]
            app.launch()
            var parts: [CGImage] = []
            var (number, count) = (1, 1)
            var size = CGSize.zero
            while number <= count {
                let marks = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH %@", "prototype-samples-\(number)-of-"))
                guard wait(until: { marks.firstMatch.exists }) else {
                    throw app.state == .runningForeground ? fail("the samples of the new component \"\(name)\" did not show", "", 0) : WalkError(message: "the samples of the new component \"\(name)\" stopped the app; they probably crashed", file: "", line: 0, crashed: true)
                }
                let mark = marks.firstMatch
                count = Int(mark.identifier.split(separator: "-").last ?? "") ?? 1
                guard count <= 12 else { throw fail("the samples of the new component \"\(name)\" are \(count) screens high. Show fewer, or give what scrolls a height: .frame(height: 400)", "", 0) }
                if look == "light" {
                    let count = nameless(in: mark.frame)
                    if count > 0 { throw fail("the samples of the new component \"\(name)\" have \(count == 1 ? "a control" : "\(count) controls") without a name, which VoiceOver cannot read. Add .accessibilityLabel(...)", "", 0) }
                }
                let (frame, screen) = (mark.frame, app.frame)
                if let picture = settle(), let part = picture.cropping(to: frame.applying(CGAffineTransform(scaleX: CGFloat(picture.width) / screen.width, y: CGFloat(picture.height) / screen.height)).integral) { parts.append(part) }
                size = CGSize(width: frame.width, height: size.height + frame.height)
                number += 1
                if number <= count { CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName("local.design-prototype.next" as CFString), nil, nil, true) }
            }
            let shot = "+\(name).png"
            try? Self.joined(parts)?.write(to: folder.appending(path: shot))
            screens.append(Screen(shot: shot, page: "+\(name)", named: true, key: "+\(name)", size: size))
        }
    }

    /// Controls that VoiceOver has no words for. A part of one that has a name, such as the switch in a row, is fine.
    private func nameless(in part: CGRect) -> Int {
        let types: [XCUIElement.ElementType] = [.button, .switch, .toggle, .link, .slider, .checkBox, .radioButton, .menuButton, .popUpButton, .textField, .secureTextField, .searchField, .textView]
        let all = app.descendants(matching: .any).matching(NSPredicate(format: "elementType IN %@", types.map(\.rawValue))).allElementsBoundByIndex.filter { !$0.frame.intersection(part).isEmpty }
        let named = { (element: XCUIElement) in !element.label.isEmpty || !(element.placeholderValue ?? "").isEmpty }
        let fine = all.filter(named).map { $0.frame.insetBy(dx: -1, dy: -1) }
        return all.filter { element in !named(element) && !fine.contains { $0.contains(element.frame) } }.count
    }

    /// Below each other, at half size like every other picture.
    private static func joined(_ parts: [CGImage]) -> Data? {
        let (width, height) = ((parts.first?.width ?? 0) / 2, parts.reduce(0) { $0 + $1.height } / 2)
        guard width > 0, let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        context.interpolationQuality = .high
        var top = Double(height)
        for part in parts {
            top -= Double(part.height) / 2
            context.draw(part, in: CGRect(x: 0, y: top, width: Double(width), height: Double(part.height) / 2))
        }
        return context.makeImage().flatMap { UIImage(cgImage: $0).pngData() }
    }

    private func step(_ action: [String: Any], _ file: String, _ line: Int) throws {
        screens[screens.count - 1].action = action
        ran[line, default: 0] += 1
        idle = nil
        searched = nil
        try alive(file, line)
        record(starts: false)
        try uncovered(file, line)
    }

    /// Something of iOS itself lies over the prototype, and would be in the picture: a request for a permission, a
    /// message, a tip. The prototype's alerts, sheets, menus and its keyboard belong to the app and are none of these.
    private func uncovered(_ file: String, _ line: Int) throws {
        let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let alert = system.alerts.firstMatch
        if alert.exists {
            throw fail("iOS itself shows \"\(alert.label)\" over the prototype. If the prototype asks for a permission or a login, show invented content instead", file, line)
        }
        // A message goes away by itself.
        let message = system.descendants(matching: .any).matching(identifier: "NotificationShortLookView").firstMatch
        if message.exists {
            guard wait(until: { !message.exists }) else { throw fail("a message of iOS lies over the prototype: \"\(message.label)\"", file, line) }
            save(settle())
        }
        // Part of the app's own tree, because the keyboard is, and named after its class.
        let tip = app.descendants(matching: .any).matching(NSPredicate(format: "identifier MATCHES %@", "(UI|TI|KB)\\w*(Introduction|Tip|Tutorial|Onboarding|Education)\\w*")).firstMatch
        if tip.exists {
            throw fail("iOS shows a tip over the keyboard: \"\(tip.staticTexts.firstMatch.label)\". It does that only once, so run the check again", file, line)
        }
    }

    /// The walk had to scroll by itself: a step of its own, so the next frame fits its screenshot.
    private func moved() {
        screens[screens.count - 1].action = ["kind": "swipe", "label": "up"]
        record(starts: false, key: key("+"))
    }

    /// The same moment has the same name in every set, also when one of them leaves a path out: the line of the
    /// restart before it, the line of its step, and how often that line has run.
    private func key(_ more: String = "") -> String { "\(start)/\(place.line)#\(ran[place.line] ?? 0)\(more)" }

    private func record(starts: Bool, key: String? = nil) {
        let picture = settle()
        let shown = marked()
        if let page = shown.first, !shown.contains(current) { current = page }
        screens.append(Screen(shot: "", page: current, starts: starts, key: key ?? self.key()))
        save(picture)
        if screens.count == 1 { brightness = Double(Self.gray(picture, 1, 1)[0]) / 255 }
    }

    /// Wait for something. If it was not there at once, the screen has moved on
    /// since its step was recorded, so its picture is taken again.
    private func arrive(_ done: () -> Bool, scrolling: Bool = false) -> Bool {
        if done() { return true }
        if scrolling {
            if !wait(until: done, seconds: 1.5), scrolled(to: done) { return true }
        }
        guard wait(until: done) || tappedAgain() && wait(until: done) else { return false }
        save(settle())
        return true
    }

    /// At half size: sharp enough to review, a quarter of the space. A screen that looks
    /// like an earlier one uses its picture, so the reviewer can go on from there both ways.
    private func save(_ picture: CGImage?) {
        guard let image = picture, !screens.isEmpty else { return }
        let (width, height) = (image.width / 2, image.height / 2)
        guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return }
        context.interpolationQuality = .high
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        guard let data = context.data else { return }
        let last = screens.count - 1
        // Without the bottom edge, where the system shows and hides its home indicator.
        let pixels = [UInt8](UnsafeRawBufferPointer(start: data, count: height * 98 / 100 * width * 4))
        screens[last].pixels = pixels
        if let earlier = screens.dropLast().first(where: { Self.alike($0.pixels, pixels) }) {
            screens[last].shot = earlier.shot
            return
        }
        screens[last].shot = String(format: "%03d.png", last)
        try? context.makeImage().flatMap { UIImage(cgImage: $0).pngData() }?.write(to: folder.appending(path: screens[last].shot))
    }

    func save(_ error: WalkError?) {
        let list = screens.map { screen in
            var entry: [String: Any] = ["shot": screen.shot, "page": screen.page, "key": screen.key]
            if let state = screen.state { entry["state"] = state }
            if screen.named { entry["named"] = true }
            if screen.starts { entry["starts"] = true }
            if let action = screen.action { entry["action"] = action }
            if let size = screen.size { entry["size"] = [size.width, size.height] }
            if !screen.shows.isEmpty { entry["shows"] = screen.shows }
            return entry
        }
        let size = app.state != .runningForeground || app.frame.isEmpty ? CGRect(x: 0, y: 0, width: 402, height: 874) : app.frame
        var result: [String: Any] = ["size": [size.width, size.height], "brightness": brightness, "retries": retries, "ignored": ignored, "screens": list]
        let errors = failures + (error.map { [$0] } ?? [])
        if !errors.isEmpty {
            result["errors"] = errors.enumerated().map { i, error in
                // A failed assertion does not stop the walk, so there can be several, and each is saved as it happens.
                let shot = "_failed\(i == 0 ? "" : "-\(i + 1)").png"
                let picture = folder.appending(path: shot)
                if !FileManager.default.fileExists(atPath: picture.path) { try? XCUIScreen.main.screenshot().pngRepresentation.write(to: picture) }
                var entry: [String: Any] = ["message": error.message, "file": error.file, "line": error.line, "crashed": error.crashed, "shot": shot]
                if let before = error.before {
                    let name = shot.replacingOccurrences(of: "failed", with: "before")
                    try? before.write(to: folder.appending(path: name))
                    entry["before"] = name
                }
                return entry
            }
        }
        try? JSONSerialization.data(withJSONObject: result).write(to: folder.appending(path: "walk.json"))
    }

    // MARK: - Waiting

    private func fail(_ message: String, _ file: String, _ line: Int) -> WalkError {
        // Whatever was looked for, this is the reason.
        if app.state == .notRunning { return crash(file, line) }
        let hint = idle.map { ". The tap on \"\($0.name)\" just before this changed nothing: something may cover it, or it does nothing" } ?? ""
        return WalkError(message: message + hint, file: file, line: line, before: beforeSearch())
    }

    /// Nothing if the walk did not scroll, or went back to where it was: then one picture says it all.
    private func beforeSearch() -> Data? {
        guard let picture = searched else { return nil }
        searched = nil
        return same(Self.gray(picture, 48, 104), thumbnail()) ? nil : UIImage(cgImage: picture).pngData()
    }

    private func crash(_ file: String, _ line: Int) -> WalkError {
        WalkError(message: "the app is not running any more; it probably crashed", file: file, line: line, crashed: true)
    }

    /// Assertions of Walk.swift that failed. Saved at once, because the walk may not come to its end.
    private(set) var failures: [WalkError] = []

    func add(_ issue: XCTIssue) {
        let at = issue.sourceCodeContext.location
        // Nothing is on the screen of an app that is gone, so there the crash is the reason.
        let crashed = app.state == .notRunning
        failures.append(WalkError(message: issue.compactDescription + (crashed ? ". The app is not running any more; it probably crashed" : ""), file: at?.fileURL.path ?? place.file, line: at?.lineNumber ?? place.line, crashed: crashed, before: crashed ? nil : beforeSearch()))
        save(WalkError?.none)
    }

    /// XCTest ends the test by itself when it looks at an app that is gone, so record it first.
    func saveCrash() {
        if !screens.isEmpty, app.state == .notRunning { save(crash(place.file, place.line)) }
    }

    /// What came late, after the last step.
    func end() throws { if app.state == .runningForeground { try uncovered(place.file, place.line) } }

    private func alive(_ file: String, _ line: Int) throws {
        place = (file, line)
        if app.state != .runningForeground, !wait(until: { self.app.state == .runningForeground }) { throw fail("the app is not running any more; it probably crashed", file, line) }
    }

    /// Looks first: XCUITest's own waiting always costs a second. Long enough for a
    /// Mac that is busy with other work; only a walk that fails waits this long.
    private func wait(until done: () -> Bool, seconds: Double = 15) -> Bool {
        let end = Date.now.addingTimeInterval(seconds)
        repeat {
            if done() { return true }
            Thread.sleep(forTimeInterval: 0.2)
        } while Date.now < end
        return false
    }

    /// Wait until two looks at the screen agree. A blinking cursor is too small to matter.
    @discardableResult private func settle() -> CGImage? {
        var picture = XCUIScreen.main.screenshot().image.cgImage
        var last = Self.gray(picture, 48, 104)
        for _ in 0..<12 {
            Thread.sleep(forTimeInterval: 0.15)
            picture = XCUIScreen.main.screenshot().image.cgImage
            let next = Self.gray(picture, 48, 104)
            if same(last, next) { break }
            last = next
        }
        return picture
    }

    /// Leaves out the bottom edge, where the system shows and hides its home indicator.
    private func same(_ a: [UInt8], _ b: [UInt8]) -> Bool { !zip(a, b).dropLast(48 * 4).contains { abs(Int($0) - Int($1)) > 6 } }

    /// No pixel differs visibly. Glass effects never come out exactly the same twice.
    private static func alike(_ a: [UInt8], _ b: [UInt8]) -> Bool {
        guard a.count == b.count, !a.isEmpty else { return false }
        let count = vDSP_Length(a.count)
        var (x, y) = ([Float](repeating: 0, count: a.count), [Float](repeating: 0, count: a.count))
        vDSP_vfltu8(a, 1, &x, 1, count)
        vDSP_vfltu8(b, 1, &y, 1, count)
        var most: Float = 0
        vDSP_maxmgv(vDSP.subtract(x, y), 1, &most, count)
        return most <= 8
    }

    /// `searching`: the walk is about to scroll by itself. The first time in a step, the picture is kept in case the step fails.
    private func thumbnail(searching: Bool = false) -> [UInt8] {
        let picture = XCUIScreen.main.screenshot().image.cgImage
        if searching, searched == nil { searched = picture }
        return Self.gray(picture, 48, 104)
    }

    private static func gray(_ picture: CGImage?, _ width: Int, _ height: Int) -> [UInt8] {
        var pixels = [UInt8](repeating: 0, count: width * height)
        guard let image = picture else { return pixels }
        let context = CGContext(data: &pixels, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0)
        context?.interpolationQuality = .medium
        context?.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return pixels
    }
}

/// One test per set. The check chooses which to run and reads walk.json afterwards.
final class PrototypeWalk: XCTestCase {
    private static var failed = false
    private static var lightness: Double?
    private var recorder: Walk?
    private var gone = false

    override func record(_ issue: XCTIssue) {
        // Saving can lead to another issue.
        if !gone, Thread.isMainThread, let recorder {
            gone = true
            MainActor.assumeIsolated { recorder.saveCrash() }
            gone = false
        }
        let count = testRun?.totalFailureCount ?? 0
        // For a failure of XCUITest itself, such as typing without a field, XCTest ends the test in here.
        super.record(issue)
        // A failed assertion comes back, and the walk goes on. An expected failure does not count.
        if let recorder, Thread.isMainThread, testRun?.totalFailureCount ?? 0 > count { MainActor.assumeIsolated { recorder.add(issue) } }
    }

    @MainActor func test1Light() { run("light", dark: false) }
    @MainActor func test2Dark() { run("dark", dark: true) }
    @MainActor func test3Large() { run("large", dark: false, textSize: "UICTContentSizeCategoryAccessibilityL") }

    @MainActor private func run(_ look: String, dark: Bool, textSize: String = "UICTContentSizeCategoryL") {
        // The first failure is enough; the same step would fail again.
        if Self.failed { return }
        let environment = ProcessInfo.processInfo.environment
        guard let root = environment["WALK_FOLDER"], let locale = environment["WALK_LOCALE"] else { return XCTFail("run this with proto.mjs check") }
        let set = [look, environment["WALK_SIZE"] ?? ""].filter { !$0.isEmpty }.joined(separator: "-")
        let folder = URL(filePath: root).appending(path: set)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        XCUIDevice.shared.appearance = dark ? .dark : .light
        let language = locale.replacingOccurrences(of: "_[A-Z0-9]+$", with: "", options: .regularExpression)
        let make = { Walk(set: set, folder: folder, components: (environment["WALK_COMPONENTS"] ?? "").split(separator: ",").map(String.init), arguments: ["-prototype-walk", "YES", "-AppleLanguages", "(\(language))", "-AppleLocale", locale, "-UIPreferredContentSizeCategoryName", textSize]) }
        var recorder = make()
        self.recorder = recorder
        var retries = 0
        do {
            try recorder.restart()
            // The simulator sometimes accepts dark mode and stays light. Setting it again usually helps.
            for _ in 0..<2 where dark && recorder.brightness > (Self.lightness ?? 0) - 0.1 && Self.lightness != nil {
                XCUIDevice.shared.appearance = .light
                Thread.sleep(forTimeInterval: 1)
                XCUIDevice.shared.appearance = .dark
                Thread.sleep(forTimeInterval: 1)
                recorder = make()
                self.recorder = recorder
                retries += 1
                try recorder.restart()
            }
            if !dark { Self.lightness = Self.lightness ?? recorder.brightness }
            recorder.retries = retries
            try walk(recorder)
            try recorder.end()
            if recorder.failures.isEmpty { try recorder.samples() }
            recorder.save(nil)
            Self.failed = !recorder.failures.isEmpty
        } catch let error as WalkError {
            Self.failed = true
            recorder.save(error)
            self.recorder = nil
            XCTFail(error.message)
        } catch {
            Self.failed = true
            recorder.save(WalkError(message: "\(error)", file: "", line: 0))
            self.recorder = nil
            XCTFail("\(error)")
        }
    }
}
