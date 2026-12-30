// The walk of a Mac prototype, inside the app itself. Same helpers as on iPhone: every
// action uses a real control through real events of this app and records a screenshot.
import Accelerate
import SwiftUI

nonisolated struct WalkError: Error { let message: String; let file: String; let line: Int }
private nonisolated struct NextPart: Error {}

nonisolated final class Walk: @unchecked Sendable {
    struct Node {
        let object: AnyObject, window: NSWindow, role: String, label: String, title: String, id: String, value: String, placeholder: String
        /// In screen coordinates, from the bottom left.
        let frame: CGRect
        let enabled: Bool
        var beside = ""
        var name: String { [label, title, placeholder, beside, id].first { !$0.isEmpty } ?? "" }
    }

    private let folder = URL(fileURLWithPath: Desk.setting("walk-folder") ?? "/tmp")
    /// A restart needs a new process. Each one runs a single part of the walk and skips the others.
    private let wanted = Int(Desk.setting("walk-part") ?? "0") ?? 0
    private var part = 0
    private var skipping: Bool { part != wanted }
    private let size: CGSize = {
        let parts = (Desk.setting("walk-size") ?? "1200x760").split(separator: "x").compactMap { Double($0) }
        return CGSize(width: parts[0], height: parts[1])
    }()
    /// Room around the window for its shadow, and for popovers that reach over its edge.
    private let margin = 56.0
    private var canvas = CGRect.zero

    // MARK: Pages and states

    func page(_ id: String, file: String = #filePath, line: Int = #line) throws {
        if skipping { return }
        guard wait({ self.marked().contains(id) }) else { throw fail("expected page \"\(id)\", but the app shows \(marked())", file, line) }
        name(id, nil)
    }

    func state(_ page: String, _ state: String, file: String = #filePath, line: Int = #line) throws {
        if skipping { return }
        guard wait({ self.marked().contains(page) }) else { throw fail("state \"\(state)\" belongs to page \"\(page)\", but the app shows \(marked())", file, line) }
        name(page, state)
    }

    func restart(state: String = "") throws {
        if part == wanted {
            throw NextPart()
        }
        part += 1
        plan.append(state)
    }
    /// The states of all restarts, collected when no part is wanted, so the parts can run side by side.
    private var plan: [String] = []

    // MARK: Actions

    func tap(_ name: String, file: String = #filePath, line: Int = #line) throws {
        if skipping { return }
        let node = try control(name, file, line)
        let area = node.frame
        try hit(node, file, line)
        click(node, .leftMouseDown, .leftMouseUp)
        step(["kind": "tap", "label": node.name, "frame": inCanvas(area)])
    }

    /// Click a button that opens a menu, or right-click any control. The menu shows as a drawing of the
    /// real items; `tap` one of them next, or `closeMenu()`.
    func menu(_ name: String, right: Bool = false, file: String = #filePath, line: Int = #line) throws {
        if skipping { return }
        let node = try control(name, file, line)
        try hit(node, file, line)
        on { Desk.menu = nil }
        if right {
            on {
                // What AppKit does on a right click: ask the view under the pointer, then the views around it.
                let place = node.window.convertPoint(fromScreen: CGPoint(x: node.frame.midX, y: node.frame.midY))
                guard let event = NSEvent.mouseEvent(with: .rightMouseDown, location: place, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: node.window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1), let root = node.window.contentView?.superview else { return }
                var view = root.hitTest(place)
                while let at = view, Desk.menu == nil { Desk.menu = at.menu(for: event); view = at.superview }
            }
        } else { click(node, .leftMouseDown, .leftMouseUp) }
        if Desk.setting("walk-real-menu") != nil { return realMenu() }
        guard wait({ self.on { Desk.menu != nil } }) else { throw fail("\"\(name)\" opened no menu", file, line) }
        let area = node.frame
        on { MenuDrawing.show(Desk.menu!, below: node.frame, on: node.window, pointer: right) }
        step(right ? ["kind": "other", "label": "Right-click \(node.name)"] : ["kind": "tap", "label": node.name, "frame": inCanvas(area)])
    }

    /// Only for the experiment: what happens when a menu really opens.
    private func realMenu() {
        Thread.sleep(forTimeInterval: 0.6)
        on {
            Desk.log.append("tracking mode \(RunLoop.main.currentMode?.rawValue ?? "-")")
            for window in NSApp.windows where window.isVisible { Desk.log.append("open \(Swift.type(of: window)) \(NSStringFromRect(window.frame)) level \(window.level.rawValue)") }
        }
        save(on { self.capture() }, "_real-menu.png")
        on { Desk.tracked?.cancelTrackingWithoutAnimation() }
    }

    func closeMenu() {
        if skipping { return }
        on { MenuDrawing.close() }
        step(["kind": "other", "label": "Close the menu"])
    }

    func shortcut(_ key: String, _ flags: NSEvent.ModifierFlags = .command, _ text: String, file: String = #filePath, line: Int = #line) throws {
        if skipping { return }
        let used = on { () -> Bool in
            guard let window = Desk.key, let event = self.key(key, window, flags) else { return false }
            return window.performKeyEquivalent(with: event) || NSApp.mainMenu?.performKeyEquivalent(with: event) == true
        }
        guard used else { throw fail("nothing reacts to the shortcut \(text)", file, line) }
        step(["kind": "other", "label": "Press \(text)"])
    }

    func type(_ text: String, into field: String, file: String = #filePath, line: Int = #line) throws {
        if skipping { return }
        let node = try control(field, fields: true, file, line)
        if on({ (node.window.firstResponder as? NSView).map { !node.window.convertToScreen($0.convert($0.bounds, to: nil)).intersects(node.frame) } ?? true }) { try tap(field, file: file, line: line) }
        // Through the text system, as the keyboard does at the end of its way. Single key events lost letters
        // while SwiftUI was updating the field.
        guard wait({ self.on { node.window.firstResponder is NSTextInputClient } }) else { throw fail("\"\(field)\" did not take the focus", file, line) }
        on { (node.window.firstResponder as? NSTextInputClient)?.insertText(text, replacementRange: NSRange(location: NSNotFound, length: 0)) }
        guard wait({ self.nodes().contains { Self.fields.contains($0.role) && $0.value.contains(text) } }) else { throw fail("typed \"\(text)\" into \"\(field)\", but the field does not show it", file, line) }
        step(["kind": "type", "label": text])
    }

    func see(_ text: String, file: String = #filePath, line: Int = #line) throws {
        if skipping { return }
        guard wait({ self.shows(text) }) else { throw fail("never saw \"\(text)\"", file, line) }
        refresh()
    }

    func gone(_ text: String, file: String = #filePath, line: Int = #line) throws {
        if skipping { return }
        guard wait({ !self.shows(text) }) else { throw fail("\"\(text)\" is still on the screen", file, line) }
        refresh()
    }

    // MARK: - Events

    private var number = 0
    private func click(_ node: Node, _ down: NSEvent.EventType, _ up: NSEvent.EventType) {
        on {
            if node.window !== Desk.key, node.window.canBecomeKey { node.window.orderFront(nil) }
            let place = node.window.convertPoint(fromScreen: CGPoint(x: node.frame.midX, y: node.frame.midY))
            self.number += 1
            // Into this app's own queue: a control that tracks the mouse finds the button going up there.
            for (type, pressure) in [(down, Float(1)), (up, 0)] {
                if let event = NSEvent.mouseEvent(with: type, location: place, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: node.window.windowNumber, context: nil, eventNumber: self.number, clickCount: 1, pressure: pressure) { NSApp.postEvent(event, atStart: false) }
            }
        }
    }

    @MainActor private func key(_ text: String, _ window: NSWindow, _ flags: NSEvent.ModifierFlags) -> NSEvent? {
        NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, characters: text, charactersIgnoringModifiers: text, isARepeat: false, keyCode: 0)
    }

    /// Would a click there reach the control? Another window or a view on top would take it.
    private func hit(_ node: Node, _ file: String, _ line: Int) throws {
        let middle = CGPoint(x: node.frame.midX, y: node.frame.midY)
        let problem: String? = on {
            guard node.enabled else { return "is disabled" }
            if let top = Desk.windows.first(where: { $0.frame.contains(middle) && $0.isVisible }), top !== node.window { return "is covered by the window \"\(top.title)\"" }
            if let sheet = node.window.attachedSheet { return "is blocked by an open sheet \(sheet.title)" }
            guard node.window.frame.contains(middle) else { return "is outside its window" }
            return nil
        }
        if let problem { throw fail("\"\(node.name)\" \(problem)", file, line) }
    }

    // MARK: - Finding

    private static let controls: Set<String> = ["AXButton", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXMenuButton", "AXLink", "AXTextField", "AXTextArea", "AXSlider", "AXIncrementor", "AXDisclosureTriangle", "AXTab", "AXComboBox", "AXSwitch", "AXDateTimeArea", "AXColorWell"]
    private static let fields: Set<String> = ["AXTextField", "AXTextArea", "AXComboBox"]

    func nodes() -> [Node] {
        on {
            var all: [Node] = []
            var seen = Set<ObjectIdentifier>()
            func visit(_ object: AnyObject, _ window: NSWindow, _ depth: Int) {
                guard depth < 60, seen.insert(ObjectIdentifier(object)).inserted else { return }
                // Asked by name: SwiftUI's own nodes do not declare the protocol, and some texts are attributed strings.
                let text = { (name: String) -> String in
                    let selector = NSSelectorFromString(name)
                    guard object.responds(to: selector), let value = object.perform(selector)?.takeUnretainedValue() else { return "" }
                    return (value as? String) ?? (value as? NSAttributedString)?.string ?? (value as? NSNumber)?.stringValue ?? ""
                }
                // Rows of a list only speak the older form of the protocol.
                if !object.responds(to: NSSelectorFromString("accessibilityChildren")) || text("accessibilityRole").isEmpty, let old = object as? NSObject, old.responds(to: NSSelectorFromString("accessibilityAttributeValue:")) {
                    let children = old.perform(NSSelectorFromString("accessibilityAttributeValue:"), with: "AXChildren")?.takeUnretainedValue() as? [AnyObject] ?? []
                    for child in children { visit(child, window, depth + 1) }
                    return
                }
                all.append(Node(object: object, window: window, role: text("accessibilityRole"), label: text("accessibilityLabel"), title: text("accessibilityTitle"), id: text("accessibilityIdentifier"), value: text("accessibilityValue"), placeholder: text("accessibilityPlaceholderValue"), frame: object.accessibilityFrame?() ?? .zero, enabled: object.isAccessibilityEnabled?() ?? true))
                for child in (object.accessibilityChildren?() ?? nil) ?? [] { visit(child as AnyObject, window, depth + 1) }
            }
            for window in Desk.windows { visit(window, window, 0) }
            // In a form, a control's name is the text beside it, for the user too.
            return all.map { node in
                guard node.name.isEmpty || node.role == "AXTextField", Self.controls.contains(node.role) else { return node }
                let beside = all.filter { $0.role == "AXStaticText" && $0.window === node.window && $0.frame.maxX <= node.frame.minX + 1 && abs($0.frame.midY - node.frame.midY) < 8 }.max { $0.frame.maxX < $1.frame.maxX }
                guard let beside, !beside.value.isEmpty else { return node }
                var named = node
                named.beside = beside.value
                return named
            }
        }
    }

    private func marked() -> [String] {
        let all = nodes()
        let front = on { Desk.key }
        let pages = all.filter { $0.id.hasPrefix("prototype-page-") }
        // With several windows open, the page is the one of the window in front.
        let own = pages.filter { $0.window === front }
        return (own.isEmpty ? pages : own).map { String($0.id.dropFirst("prototype-page-".count)) }
    }

    private func shows(_ text: String) -> Bool { nodes().contains { [$0.label, $0.title, $0.value.isEmpty ? $0.placeholder : $0.value].contains { $0.localizedCaseInsensitiveContains(text) } } }

    private func control(_ name: String, fields: Bool = false, _ file: String, _ line: Int) throws -> Node {
        var found: Node?
        var several: [Node] = []
        var shown: [Node] = []
        let search = {
            shown = self.nodes().filter { (fields ? Self.fields : Self.controls).contains($0.role) && $0.frame.width > 0 }
            let front = self.on { MenuDrawing.panel ?? Desk.key }
            let tests: [(Node) -> Bool] = [
                { [$0.label, $0.title, $0.id, $0.placeholder, $0.beside].contains { $0.caseInsensitiveCompare(name) == .orderedSame } },
                { [$0.label, $0.title].contains { $0.lowercased().hasPrefix(name.lowercased()) } },
                { [$0.label, $0.title].contains { $0.localizedCaseInsensitiveContains(name) } },
            ]
            for test in tests {
                let all = shown.filter(test)
                let own = all.filter { $0.window === front }
                let matches = own.isEmpty ? all : own
                guard let first = matches.first else { continue }
                several = Set(matches.map { NSStringFromRect($0.frame) }).count > 1 ? matches : []
                found = first
                return true
            }
            return false
        }
        guard wait(search), let found else { throw fail("no control named \"\(name)\". On the screen: \(shown.map(\.name).filter { !$0.isEmpty })", file, line) }
        if several.count > 1 { throw fail("\"\(name)\" fits several controls: \(several.map { "\($0.role) \($0.name) \($0.id)" })", file, line) }
        return found
    }

    // MARK: - Recording

    private var screens: [[String: Any]] = []
    private var steps = 0
    private(set) var brightness = 0.0

    private func name(_ page: String, _ state: String?) {
        refresh()
        if let last = screens.last, last["named"] as? Bool == true, last["page"] as? String != page || last["state"] as? String != state {
            screens[screens.count - 1]["action"] = ["kind": "same", "label": ""]
            record()
        }
        screens[screens.count - 1]["page"] = page
        screens[screens.count - 1]["state"] = state
        screens[screens.count - 1]["named"] = true
    }

    private func step(_ action: [String: Any]) {
        screens[screens.count - 1]["action"] = action
        steps += 1
        record()
    }

    /// What appears a little late belongs to the current screen.
    private func refresh() {
        guard let shot = screens.last?["shot"] as? String else { return }
        save(settle(), shot)
    }

    private func record() {
        let shot = String(format: "%d-%03d.png", wanted, screens.count)
        save(settle(), shot)
        screens.append(["shot": shot, "at": Date().timeIntervalSince(began), "page": marked().first ?? screens.last?["page"] ?? "", "key": "\(wanted).\(steps)"])
    }

    private func save(_ image: CGImage?, _ shot: String) {
        guard let image else { return }
        try? NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])?.write(to: folder.appending(path: shot))
        if screens.isEmpty { brightness = Self.brightness(image) }
    }

    private static func brightness(_ image: CGImage) -> Double {
        var pixel = [UInt8](repeating: 0, count: 4)
        let context = CGContext(data: &pixel, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        context?.interpolationQuality = .medium
        context?.draw(image, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        return Double(Int(pixel[0]) + Int(pixel[1]) + Int(pixel[2])) / 765
    }

    /// Waits until two pictures in a row are the same.
    private func settle() -> CGImage? {
        var last: CGImage?
        var bytes: Data?
        let end = Date().addingTimeInterval(4)
        while Date() < end {
            on { Desk.refocus() }
            let image = on { self.capture() }
            let data = image?.dataProvider?.data as Data?
            if data != nil, data == bytes { return image }
            (last, bytes) = (image, data)
            Thread.sleep(forTimeInterval: 0.08)
        }
        unsettled += 1
        return last
    }
    private var unsettled = 0

    private typealias OneWindow = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
    /// Marked obsolete for new code, and still the only call that shows an app its own windows sharp and with
    /// their shadow, without a permission. ScreenCaptureKit is the fallback; see the report.
    private static let oneWindow = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImage").map { unsafeBitCast($0, to: OneWindow.self) }

    /// All windows of the app, each drawn by the window server, stacked as they are on the desk.
    @MainActor private func capture() -> CGImage? {
        let whole = CGRect(x: 0, y: 0, width: canvas.width * 2, height: canvas.height * 2)
        guard let context = CGContext(data: nil, width: Int(whole.width), height: Int(whole.height), bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        let windows = Desk.windows
        var (left, up, scale) = (Double.infinity, -Double.infinity, 2.0)
        for window in windows {
            let id = UInt32(window.windowNumber)
            let key = "\(id) \(NSStringFromSize(window.frame.size)) \(window.isKeyWindow)"
            if insets[key] == nil {
                guard let image = Self.oneWindow?(.null, 1 << 3, id, 1 << 3)?.takeRetainedValue(), let bare = Self.oneWindow?(.null, 1 << 3, id, 1 << 3 | 1)?.takeRetainedValue() else { return nil }
                let sharpness = Double(bare.width) / window.frame.width
                let (a, b) = (Self.corner(image), Self.corner(bare))
                insets[key] = (CGPoint(x: (a.x - b.x) / sharpness, y: (a.y - b.y) / sharpness), sharpness)
            }
            let (inset, sharpness) = insets[key]!
            scale = sharpness
            scales.insert(Int(sharpness.rounded()))
            (left, up) = (min(left, window.frame.minX - inset.x), max(up, window.frame.maxY + inset.y))
        }
        // All in one picture: the glass of a popover or a menu needs the window behind it.
        var numbers = windows.map { UnsafeRawPointer(bitPattern: UInt($0.windowNumber)) }
        guard let list = CFArrayCreate(nil, &numbers, numbers.count, nil), let image = Self.manyWindows?(.null, list, 1 << 3)?.takeRetainedValue() else { return nil }
        let factor = 2 / scale
        context.draw(image, in: CGRect(x: (left - canvas.minX) * 2, y: whole.height - (canvas.maxY - up) * 2 - Double(image.height) * factor, width: Double(image.width) * factor, height: Double(image.height) * factor))
        return context.makeImage()
    }
    private typealias ManyWindows = @convention(c) (CGRect, CFArray, UInt32) -> Unmanaged<CGImage>?
    private static let manyWindows = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImageFromArray").map { unsafeBitCast($0, to: ManyWindows.self) }
    /// Per window: how far its shadow reaches to the left and up, and its sharpness.
    private var insets: [String: (CGPoint, Double)] = [:]

    /// Top left of the solid part of a picture. A shadow is always fainter than a window.
    private static func corner(_ image: CGImage) -> CGPoint {
        let (width, height) = (image.width, image.height)
        var alpha = [UInt8](repeating: 0, count: width * height)
        CGContext(data: &alpha, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.alphaOnly.rawValue)?.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        let solid = UInt8(Double(alpha[height / 2 * width + width / 2]) * 0.9)
        let x = (0..<width).first { alpha[height / 2 * width + $0] >= solid } ?? 0
        let y = (0..<height).first { alpha[$0 * width + width / 2] >= solid } ?? 0
        return CGPoint(x: x, y: y)
    }
    private var scales: Set<Int> = []

    private func inCanvas(_ frame: CGRect) -> [Double] {
        let shown = frame.intersection(canvas)
        return [shown.minX - canvas.minX, canvas.maxY - shown.maxY, shown.width, shown.height].map { (value: CGFloat) -> Double in (Double(value) * 10).rounded() / 10 }
    }

    // MARK: - Running

    private let began = Date()
    private func on<T>(_ work: @MainActor () -> T) -> T {
        // The app's own main thread stays free to handle events, menus and sheets as always.
        withoutActuallyEscaping(work) { work in
            nonisolated(unsafe) var result: T?
            nonisolated(unsafe) let job = work
            DispatchQueue.main.sync { MainActor.assumeIsolated { result = job() } }
            return result!
        }
    }

    private func wait(_ test: () -> Bool, seconds: Double = 4) -> Bool {
        let end = Date().addingTimeInterval(seconds)
        while true {
            on { Desk.refocus() }
            if test() { return true }
            if Date() > end { return false }
            Thread.sleep(forTimeInterval: 0.05)
        }
    }

    private func fail(_ message: String, _ file: String, _ line: Int) -> WalkError {
        save(on { self.capture() }, "_failed.png")
        let open = on { NSApp.windows.map { "window \(Swift.type(of: $0)) \($0.title) \(NSStringFromRect($0.frame)) visible \($0.isVisible) alpha \($0.alphaValue)" } }
        let tree = open + nodes().map { "\($0.role) label=\($0.label) title=\($0.title) id=\($0.id) value=\($0.value.prefix(60)) \(NSStringFromRect($0.frame)) \(Swift.type(of: $0.object))" }
        try? tree.joined(separator: "\n").write(to: folder.appending(path: "_failed.txt"), atomically: true, encoding: .utf8)
        return WalkError(message: message, file: file, line: line)
    }

    func run() {
        var problem: [String: Any]?
        DispatchQueue.global().asyncAfter(deadline: .now() + 90) { self.finish(["message": "The walk did not end within 90 seconds. The app is probably stuck.", "file": "", "line": 0, "crashed": true]) }
        do {
            if wanted == 998 { merge(); return finish(nil) }
            if wanted == 999 { try walk(self); return finish(nil) }
            guard wait({ self.on { Desk.windows.contains { $0.styleMask.contains(.titled) } } }, seconds: 20) else { throw WalkError(message: "the app opened no window", file: "", line: 0) }
            on {
                let window = Desk.windows.first { $0.styleMask.contains(.titled) }!
                let screen = NSScreen.screens[0].frame
                window.setFrame(CGRect(x: self.margin, y: screen.maxY - self.margin - self.size.height, width: self.size.width, height: self.size.height), display: true)
                Desk.home = window
                self.canvas = window.frame.insetBy(dx: -self.margin, dy: -self.margin)
                NotificationCenter.default.addObserver(forName: NSWindow.didChangeOcclusionStateNotification, object: nil, queue: .main) { _ in }
            }
            Thread.sleep(forTimeInterval: 0.3)
            _ = wait({ !self.marked().isEmpty }, seconds: 3)
            record()
            screens[0]["starts"] = true
            try walk(self)
        } catch let error as WalkError {
            problem = ["message": error.message, "file": error.file, "line": error.line]
        } catch {}
        finish(problem)
    }

    /// Materials differ by an invisible shade between two starts of the app. Pictures that look the same
    /// become the same file, so that the reviewer can click everything that was used on that screen.
    private func merge() {
        var kept: [(CGImage, [UInt8], URL)] = []
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        for file in files.filter({ $0.pathExtension == "png" && !$0.lastPathComponent.hasPrefix("_") }).sorted(by: { $0.path < $1.path }) {
            guard let image = NSBitmapImageRep(data: (try? Data(contentsOf: file)) ?? Data())?.cgImage else { continue }
            var bytes = [UInt8](repeating: 0, count: image.width * image.height * 4)
            CGContext(data: &bytes, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: image.width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)?.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
            if let same = kept.first(where: { Self.alike($0.1, bytes) }) {
                try? Data(contentsOf: same.2).write(to: file)
            } else { kept.append((image, bytes, file)) }
        }
    }

    private static func alike(_ a: [UInt8], _ b: [UInt8]) -> Bool {
        guard a.count == b.count else { return false }
        // Accelerate, because debug builds loop slowly. In pieces, because most pictures differ early.
        let piece = 1 << 18
        var (x, y, difference) = ([Float](repeating: 0, count: piece), [Float](repeating: 0, count: piece), [Float](repeating: 0, count: piece))
        return a.withUnsafeBufferPointer { a in b.withUnsafeBufferPointer { b in
            for start in stride(from: 0, to: a.count, by: piece) {
                let count = vDSP_Length(min(piece, a.count - start))
                if memcmp(a.baseAddress! + start, b.baseAddress! + start, Int(count)) == 0 { continue }
                vDSP_vfltu8(a.baseAddress! + start, 1, &x, 1, count)
                vDSP_vfltu8(b.baseAddress! + start, 1, &y, 1, count)
                vDSP_vsub(x, 1, y, 1, &difference, 1, count)
                var most: Float = 0
                vDSP_maxmgv(difference, 1, &most, count)
                if most > 2 { return false }
            }
            return true
        } }
    }

    private func finish(_ problem: [String: Any]?) {
        var result: [String: Any] = ["size": [canvas.width, canvas.height], "brightness": brightness, "screens": screens, "unsettled": unsettled, "log": Desk.log, "scales": Array(scales),
                                     "permissions": ["screenRecording": CGPreflightScreenCaptureAccess(), "accessibility": AXIsProcessTrusted()]]
        if let problem { result["error"] = problem }
        if wanted == 999 { result["plan"] = [""] + plan }
        try? JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: folder.appending(path: "part-\(wanted).json"))
        exit(0)
    }
}
