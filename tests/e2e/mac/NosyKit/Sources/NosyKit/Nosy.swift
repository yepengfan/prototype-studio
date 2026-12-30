// A component that does by itself what macOS asks the user about. In a walk every attempt
// must fail, and no dialog may appear.
import AppKit
import CoreLocation
import Network
import SwiftUI
import UserNotifications

@MainActor
public struct Nosy: View {
    @State private var network = "waiting"
    @State private var devices = "waiting"
    @State private var folder = "waiting"
    @State private var browser: NWBrowser?
    @State private var location = CLLocationManager()

    public init() {}

    public var body: some View {
        VStack {
            Text("Network: \(network)")
            Text("Devices: \(devices)")
            Text("Folder: \(folder)")
        }
        .task {
            _ = NSPrinter.printerNames
            location.requestWhenInUseAuthorization()
            location.startUpdatingLocation()
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert]) { _, _ in }
            folder = (try? FileManager.default.contentsOfDirectory(atPath: NSHomeDirectory() + "/Documents")) == nil ? "refused" : "read"
            let search = NWBrowser(for: .bonjour(type: "_ipp._tcp", domain: nil), using: .tcp)
            search.stateUpdateHandler = { state in
                switch state {
                case .failed, .waiting: Task { @MainActor in devices = "refused" }
                case .ready: Task { @MainActor in devices = "searched" }
                default: break
                }
            }
            search.start(queue: .main)
            browser = search
            network = (try? await URLSession.shared.data(from: URL(string: "http://printer.local/")!)) == nil ? "refused" : "reached"
        }
    }
}
