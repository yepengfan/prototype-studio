// Temporary: which way makes SwiftUI build its accessibility tree when no assistive tool runs?
import ApplicationServices
import SwiftUI
let mode = UserDefaults.standard.string(forKey: "mode") ?? "none"
let level = Int(CGWindowLevelForKey(.desktopWindow)) - 1
extension NSView {
    @_silgen_name("$s7SwiftUI13NSHostingViewC20accessibilityEnabledSbvsTj") func hostingSetEnabled(_ on: Bool)
    @_silgen_name("$s7SwiftUI13NSHostingViewC20accessibilityEnabledSbvgTj") func hostingEnabled() -> Bool
}
func hook(_ name: String, _ make: (IMP) -> Any) { let m = class_getInstanceMethod(NSWindow.self, NSSelectorFromString(name))!; method_setImplementation(m, imp_implementationWithBlock(make(method_getImplementation(m)))) }
struct Page: View {
    var body: some View { NavigationSplitView { List(0..<5, id: \.self) { Text("Row \($0)") } } detail: { VStack { Button("One") {}; Button("Two") {}; Text("Three") }.toolbar { Button("Bar") {} } } }
}
func count(_ object: AnyObject, _ depth: Int = 0) -> Int {
    guard depth < 40 else { return 0 }
    var children = (object.accessibilityChildren?() ?? nil) ?? []
    if children.isEmpty, let o = object as? NSObject, o.responds(to: NSSelectorFromString("accessibilityAttributeValue:")) { children = o.perform(NSSelectorFromString("accessibilityAttributeValue:"), with: "AXChildren")?.takeUnretainedValue() as? [Any] ?? [] }
    return 1 + children.reduce(0) { $0 + count($1 as AnyObject, depth + 1) }
}
func hosts(_ v: NSView) -> [NSView] { (v.responds(to: NSSelectorFromString("_accessibilityIsSwiftUIHostingView")) && NSStringFromClass(type(of: v)).contains("Hosting") ? [v] : []) + v.subviews.flatMap(hosts) }
nonisolated func ask(_ e: AXUIElement, _ depth: Int) -> Int {
    var value: CFTypeRef?; let error = AXUIElementCopyAttributeValue(e, "AXChildren" as CFString, &value)
    if depth == 0 { print("  ask error \(error.rawValue)") }
    guard depth < 30, let kids = value as? [AXUIElement] else { return 1 }
    return 1 + kids.reduce(0) { $0 + ask($1, depth + 1) }
}
final class Delegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.setActivationPolicy(.accessory)
        let me = AXUIElementCreateApplication(getpid())
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            let window = NSApp.windows.first { $0.styleMask.contains(.titled) }!
            let before = count(window)
            switch mode {
            case "enhanced": NSApp.perform(NSSelectorFromString("accessibilitySetEnhancedUserInterfaceAttribute:"), with: NSNumber(true))
            case "allows": for v in hosts(window.contentView!) { v.setValue(true, forKey: "_accessibilityAllowsAutomationElements") }
            case "setter": for v in hosts(window.contentView!) { v.hostingSetEnabled(true) }
            case "ask": Thread { let n = ask(me, 0); print("  asked \(n)") }.start()
            case "ask-enhanced": Thread { print("  set", AXUIElementSetAttributeValue(me, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue).rawValue) }.start()
            default: break
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
                print(mode, "before", before, "after", count(window), "hosts", hosts(window.contentView!).map { $0.hostingEnabled() }, "trusted", AXIsProcessTrusted())
                exit(0)
            }
        }
    }
}
@main struct Tree: App {
    @NSApplicationDelegateAdaptor var delegate: Delegate
    init() {
        typealias L = @convention(c) (NSWindow, Selector, Int) -> Void; typealias O = @convention(c) (NSWindow, Selector, Int, Int) -> Void
        hook("setLevel:") { old in { (w: NSWindow, _: Int) in unsafeBitCast(old, to: L.self)(w, NSSelectorFromString("setLevel:"), level) } as @convention(block) (NSWindow, Int) -> Void }
        hook("orderWindow:relativeTo:") { old in { (w: NSWindow, a: Int, b: Int) in w.level = .normal; unsafeBitCast(old, to: O.self)(w, NSSelectorFromString("orderWindow:relativeTo:"), a, b) } as @convention(block) (NSWindow, Int, Int) -> Void }
    }
    var body: some Scene { WindowGroup { if mode == "environment" { Page().environment(\.accessibilityEnabled, true) } else { Page() } }.defaultSize(width: 700, height: 500) }
}
