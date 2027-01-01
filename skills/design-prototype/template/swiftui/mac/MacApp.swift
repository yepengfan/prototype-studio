// Part of the design-prototype skill, compiled into every Mac prototype. Runs it as a
// normal app, or (with -walk-folder) unseen: below the wallpaper, never in front, and
// never with the real pointer or keyboard.
import SwiftUI

@main
struct PrototypeApp: App {
    @NSApplicationDelegateAdaptor private var delegate: PrototypeDelegate
    init() {
        // These two need no window, and end the app here.
        if let file = Desk.setting("walk-plan") { Desk.crashQuietly(); WalkPlan.write(to: file) }
        if let folder = Desk.setting("walk-finish") { Pictures.finish(URL(fileURLWithPath: folder)) }
        if Desk.walking { Desk.install() }
    }

    var body: some Scene {
        WindowGroup { Setup { first } }.defaultSize(Desk.size("prototype-window") ?? CGSize(width: 1200, height: 760))
        #if PROTOTYPE_MENUS
            .commands { Menus() }
        #endif
        #if PROTOTYPE_WINDOWS
        Windows()
        #endif
    }

    @ViewBuilder private var first: some View {
        #if PROTOTYPE_COMPONENTS
        if SampleSheet.wanted.isEmpty { Flow() } else { SampleSheet() }
        #else
        Flow()
        #endif
    }
}

final class PrototypeDelegate: NSObject, NSApplicationDelegate {
    func applicationWillFinishLaunching(_ notification: Notification) {
        guard Desk.walking else { return }
        NSApp.setActivationPolicy(.accessory)
        NSApp.appearance = NSAppearance(named: Desk.setting("walk-dark") == "1" ? .darkAqua : .aqua)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard Desk.walking else { return }
        Desk.askForControls()
        let walk = Walk()
        Thread { walk.run() }.start()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { !Desk.walking }
}
