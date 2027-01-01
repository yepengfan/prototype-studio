// Watches the desktop from outside while a walk runs: which app is in front, where the pointer
// is, whether a window of the prototype lies above the wallpaper, and whether macOS put up a
// dialog of its own, such as a request for a permission. Changes nothing.
// Usage: desktop <process name> <output.json>; ends when its input closes.
import AppKit

let (name, output) = (CommandLine.arguments[1], CommandLine.arguments[2])
let wallpaper = Int(CGWindowLevelForKey(.desktopWindow))
var samples = 0, front = 0, above = 0, below = 0, moves = 0
var pointer = NSEvent.mouseLocation
/// The programs that show the dialogs of macOS: permissions, passwords, crashes, blocked apps.
let askers: Set = ["UserNotificationCenter", "SecurityAgent", "universalAccessAuthWarn", "coreautha", "CoreServicesUIAgent", "ReportCrash", "Problem Reporter"]
var asked: [Int: String] = [:]
/// How large the windows of the prototype were that anybody could see.
var sizes: Set<String> = []
func windows() -> [[String: Any]] { CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? [] }
func dialogs(_ list: [[String: Any]]) -> [Int: String] {
    Dictionary(list.compactMap { window in
        guard let owner = window[kCGWindowOwnerName as String] as? String, askers.contains(owner), let number = window[kCGWindowNumber as String] as? Int else { return nil }
        return (number, owner)
    }, uniquingKeysWith: { first, _ in first })
}
/// Was there before, so it is not of this run.
let earlier = dialogs(windows())

Timer.scheduledTimer(withTimeInterval: 0.02, repeats: true) { _ in
    samples += 1
    if NSWorkspace.shared.frontmostApplication?.localizedName == name { front += 1 }
    let at = NSEvent.mouseLocation
    if at != pointer { (moves, pointer) = (moves + 1, at) }
    let list = windows()
    for (number, owner) in dialogs(list) where earlier[number] == nil { asked[number] = owner }
    let layers = list.filter { $0[kCGWindowOwnerName as String] as? String == name }.compactMap { $0[kCGWindowLayer as String] as? Int }
    if layers.contains(where: { $0 >= wallpaper }) { above += 1 }
    for window in list where window[kCGWindowOwnerName as String] as? String == name && window[kCGWindowLayer as String] as? Int == 0 {
        if let frame = (window[kCGWindowBounds as String] as? NSDictionary).flatMap({ CGRect(dictionaryRepresentation: $0) }) {
            // Whoever waits for a window reads this.
            if sizes.isEmpty { print("shown"); fflush(stdout) }
            sizes.insert("\(Int(frame.width))x\(Int(frame.height))")
        }
    }
    if layers.contains(where: { $0 < wallpaper }) { below += 1 }
}
DispatchQueue.global().async {
    while readLine() != nil {}
    DispatchQueue.main.async {
        let result: [String: Any] = ["systemDialogs": asked.values.sorted(), "openBefore": earlier.count, "samples": samples, "prototypeInFront": front, "aboveWallpaper": above, "belowWallpaper": below, "pointerMoved": moves, "sizes": sizes.sorted()]
        try! JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: URL(fileURLWithPath: output))
        exit(0)
    }
}
RunLoop.main.run()
