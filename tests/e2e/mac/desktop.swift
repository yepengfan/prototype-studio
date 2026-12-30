// Watches the desktop from outside while a walk runs: which app is in front, where the pointer
// is, and whether a window of the prototype lies above the wallpaper. Changes nothing.
// Usage: desktop <process name> <output.json>; ends when its input closes.
import AppKit

let (name, output) = (CommandLine.arguments[1], CommandLine.arguments[2])
let wallpaper = Int(CGWindowLevelForKey(.desktopWindow))
var samples = 0, front = 0, above = 0, below = 0, moves = 0
var pointer = NSEvent.mouseLocation

Timer.scheduledTimer(withTimeInterval: 0.02, repeats: true) { _ in
    samples += 1
    if NSWorkspace.shared.frontmostApplication?.localizedName == name { front += 1 }
    let at = NSEvent.mouseLocation
    if at != pointer { (moves, pointer) = (moves + 1, at) }
    let layers = (CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []).filter { $0[kCGWindowOwnerName as String] as? String == name }.compactMap { $0[kCGWindowLayer as String] as? Int }
    if layers.contains(where: { $0 >= wallpaper }) { above += 1 }
    if layers.contains(where: { $0 < wallpaper }) { below += 1 }
}
DispatchQueue.global().async {
    while readLine() != nil {}
    DispatchQueue.main.async {
        let result = ["samples": samples, "prototypeInFront": front, "aboveWallpaper": above, "belowWallpaper": below, "pointerMoved": moves]
        try! JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: URL(fileURLWithPath: output))
        exit(0)
    }
}
RunLoop.main.run()
