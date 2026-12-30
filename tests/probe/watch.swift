// Watches the desktop while a walk runs, from outside: which app is in front, where the
// pointer is, and which windows of the prototype a person could see. Changes nothing.
// Usage: watch <process name> <output.json>; ends when its input closes.
import AppKit

let name = CommandLine.arguments[1]
let output = CommandLine.arguments[2]
let began = Date()
var events: [[String: Any]] = []
var samples = 0, visible = 0, ownFront = 0, maximum = 0.0
var seen = Set<String>()
var front = "", pointer = NSEvent.mouseLocation, pointerMoves = 0

func note(_ kind: String, _ text: String) { events.append(["at": (Date().timeIntervalSince(began) * 100).rounded() / 100, "kind": kind, "text": text]) }

func sample() {
    samples += 1
    let app = NSWorkspace.shared.frontmostApplication
    let now = app?.localizedName ?? "none"
    if now != front { note("front", now == name || front.isEmpty ? now : "another app"); front = now }
    if now == name { ownFront += 1 }
    let at = NSEvent.mouseLocation
    if at != pointer { pointerMoves += 1; pointer = at }
    let screens = NSScreen.screens.map { CGRect(x: $0.frame.minX, y: NSScreen.screens[0].frame.maxY - $0.frame.maxY, width: $0.frame.width, height: $0.frame.height) }
    var shown = false
    for window in CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? [] {
        guard let owner = window[kCGWindowOwnerName as String] as? String, owner == name || owner.contains("XCTRunner") || owner.contains("Runner"), let bounds = window[kCGWindowBounds as String] as? NSDictionary, let frame = CGRect(dictionaryRepresentation: bounds) else { continue }
        let alpha = window[kCGWindowAlpha as String] as? Double ?? 1
        let part = screens.map { $0.intersection(frame) }.filter { !$0.isNull }.map { $0.width * $0.height }.max() ?? 0
        guard part > 0, alpha > 0.01 else { continue }
        shown = true
        maximum = max(maximum, part)
        let key = "\(owner) \(Int(frame.minX)),\(Int(frame.minY)) \(Int(frame.width))x\(Int(frame.height)) layer \(window[kCGWindowLayer as String] ?? 0) alpha \(alpha)"
        if seen.insert(key).inserted { note("window on screen", key) }
    }
    if shown { visible += 1 }
    // A permission or password dialog belongs to one of the system's own helpers.
    for window in CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? [] {
        guard let owner = window[kCGWindowOwnerName as String] as? String else { continue }
        if ["SecurityAgent", "UserNotificationCenter", "universalAccessAuthWarn", "coreautha", "CoreServicesUIAgent", "testmanagerd", "Automation Mode", "automationmode-writer", "AutomationModeUI", "Notification Center", "NotificationCenter"].contains(owner), seen.insert("system " + owner).inserted { note("system window", owner) }
    }
}

Timer.scheduledTimer(withTimeInterval: 0.02, repeats: true) { _ in sample() }
DispatchQueue.global().async {
    while readLine() != nil {}
    DispatchQueue.main.async {
        let result: [String: Any] = ["seconds": Date().timeIntervalSince(began).rounded(), "samples": samples, "samplesPrototypeInFront": ownFront, "samplesPrototypeWindowVisible": visible, "samplesPointerMoved": pointerMoves, "largestVisibleArea": maximum, "events": events]
        try! JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: URL(fileURLWithPath: output))
        exit(0)
    }
}
RunLoop.main.run()
