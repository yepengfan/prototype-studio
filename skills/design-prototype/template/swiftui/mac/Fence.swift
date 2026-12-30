// Part of the design-prototype skill. Fences a walked Mac prototype in, for this process only:
// no network, no search for printers or devices, no notifications, no location, no personal
// folders. macOS asks the user for permission when an app first does one of these, in a dialog
// above everything. Behind the fence the attempt fails at once, and nobody is asked.
import Foundation

enum Fence {
    static let function = "sandbox_init"
    private typealias Apply = @convention(c) (UnsafePointer<CChar>, UInt64, UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>) -> Int32

    /// What macOS runs for an app that prints, looks up a name, notifies or asks where it is.
    private static let services = [
        "com.apple.printtool.agent", "com.apple.printtool.daemon",
        "com.apple.dnssd.service", "com.apple.nsurlsessiond",
        "com.apple.usernotifications.usernotificationservice",
        "com.apple.locationd.desktop.registration", "com.apple.locationd.desktop.synchronous",
    ]

    /// False when this macOS has no such fence, or when it does not hold.
    static func putUp() -> Bool {
        guard let found = dlsym(UnsafeMutableRawPointer(bitPattern: -2), function) else { return false }
        let personal = ["Desktop", "Documents", "Downloads"].map { "(subpath \(quoted(NSHomeDirectory() + "/" + $0)))" }
        // The app itself and its pictures can lie in one of these folders.
        let own = [Bundle.main.bundlePath, Desk.setting("walk-folder") ?? "/dev/null"].map { "(subpath \(quoted($0)))" }
        let rules = """
        (version 1)
        (allow default)
        (deny network*)
        (deny mach-lookup \(services.map { "(global-name \"\($0)\")" }.joined(separator: " ")))
        (deny file-read-data file-write* \(personal.joined(separator: " ")))
        (allow file-read-data file-write* \(own.joined(separator: " ")))
        """
        var problem: UnsafeMutablePointer<CChar>?
        return unsafeBitCast(found, to: Apply.self)(rules, 0, &problem) == 0 && holds
    }

    private static func quoted(_ path: String) -> String {
        let real = URL(fileURLWithPath: path).resolvingSymlinksInPath().path
        // macOS shortens /private/tmp and /private/var again, but the rules need the full path.
        let full = ["/tmp", "/var", "/etc"].contains { real == $0 || real.hasPrefix($0 + "/") } ? "/private" + real : real
        return "\"" + full.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\""
    }

    /// Knocks on this computer's own door, which never asks anybody: it must not even get that far.
    private static var holds: Bool {
        let knock = socket(AF_INET, SOCK_STREAM, 0)
        guard knock >= 0 else { return errno == EPERM }
        defer { Darwin.close(knock) }
        var address = sockaddr_in()
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = UInt16(9).bigEndian
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        let answer = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(knock, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
        return answer != 0 && errno == EPERM
    }
}
