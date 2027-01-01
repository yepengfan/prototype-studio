// Part of the design-prototype skill. Takes the pictures of a walked Mac prototype: only
// its own windows, always sharp, with glass and shadow, and without a permission.
import Accelerate
import SwiftUI

@MainActor
final class Pictures {
    private typealias OneWindow = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
    private typealias ManyWindows = @convention(c) (CGRect, CFArray, UInt32) -> Unmanaged<CGImage>?
    /// Marked obsolete for new code, so they are looked up by name. Still the only calls that show an
    /// app its own windows sharp and with their shadow, without asking for Screen Recording.
    private static let calls = ["CGWindowListCreateImage", "CGWindowListCreateImageFromArray"]
    private static func call(_ name: String) -> UnsafeMutableRawPointer? { dlsym(UnsafeMutableRawPointer(bitPattern: -2), name) }
    static var missing: [String] { calls.filter { call($0) == nil }.map { "the function \($0)" } }
    private static let oneWindow = call(calls[0]).map { unsafeBitCast($0, to: OneWindow.self) }
    private static let manyWindows = call(calls[1]).map { unsafeBitCast($0, to: ManyWindows.self) }

    /// The main window with room for its shadow, in screen coordinates. Every picture shows at least this.
    let base: CGRect
    /// What the last picture shows. It is larger while a popover or another window reaches further out.
    private(set) var canvas: CGRect
    /// How far that is beyond the base: to the left, up, to the right and down.
    var reach: [Double] { [base.minX - canvas.minX, canvas.maxY - base.maxY, canvas.maxX - base.maxX, base.minY - canvas.minY] }
    /// Why the last picture could not be used, or nil.
    private(set) var problem: String?
    /// Per window: how far its shadow reaches to the left and up, how large it is with it, and its sharpness.
    private var insets: [String: (CGPoint, CGSize, Double)] = [:]

    init(base: CGRect) { (self.base, canvas) = (base, base) }

    /// All windows of the app, drawn by the window server, stacked as they are on the desk.
    func take() -> CGImage? {
        let windows = Desk.windows
        if let exposed = Desk.exposed {
            windows.forEach { $0.orderOut(nil) }
            problem = exposed
            return nil
        }
        guard !windows.isEmpty else { return refuse("no window is open") }
        var (left, up, scale) = (Double.infinity, -Double.infinity, 2.0)
        var shown = base
        for window in windows {
            let id = UInt32(window.windowNumber)
            let key = "\(id) \(NSStringFromSize(window.frame.size)) \(window.isKeyWindow)"
            if insets[key] == nil {
                guard let image = Self.oneWindow?(.null, 1 << 3, id, 1 << 3)?.takeRetainedValue(), let bare = Self.oneWindow?(.null, 1 << 3, id, 1 << 3 | 1)?.takeRetainedValue() else { return refuse("macOS gave no picture of the window \"\(window.title)\"") }
                let sharpness = Double(bare.width) / window.frame.width
                let (a, b) = (Self.corner(image), Self.corner(bare))
                insets[key] = (CGPoint(x: (a.x - b.x) / sharpness, y: (a.y - b.y) / sharpness), CGSize(width: Double(image.width) / sharpness, height: Double(image.height) / sharpness), sharpness)
            }
            let (inset, size, sharpness) = insets[key]!
            scale = sharpness
            (left, up) = (min(left, window.frame.minX - inset.x), max(up, window.frame.maxY + inset.y))
            // macOS also keeps windows that show nothing, anywhere on the desk.
            let all = CGRect(x: window.frame.minX - inset.x, y: window.frame.maxY + inset.y - size.height, width: size.width, height: size.height)
            // The first window's own shadow never needs more room, but what it shows can make it larger than it was.
            if !base.contains(window === Desk.home ? window.frame : all), let image = Self.oneWindow?(.null, 1 << 3, id, 1 << 3)?.takeRetainedValue(), Self.shows(image) { shown = shown.union(all).integral }
        }
        canvas = shown
        let whole = CGRect(x: 0, y: 0, width: canvas.width * 2, height: canvas.height * 2)
        guard let context = Self.context(Int(whole.width), Int(whole.height)) else { return refuse("the windows reach over an area of \(Int(canvas.width)) by \(Int(canvas.height)) points, which is too large for a picture") }
        // All in one picture: the glass of a popover or a menu needs the window behind it.
        var numbers = windows.map { UnsafeRawPointer(bitPattern: UInt($0.windowNumber)) }
        guard let list = CFArrayCreate(nil, &numbers, numbers.count, nil), let image = Self.manyWindows?(.null, list, 1 << 3)?.takeRetainedValue() else { return refuse("macOS gave no picture of the app's windows") }
        guard (scale - 2).magnitude < 0.05 else { return refuse("macOS drew the window at \(scale) pixels per point instead of 2, so the picture would not be sharp") }
        guard !Self.empty(image) else { return refuse("macOS gave an empty picture of the app's windows") }
        let draw = { (image: CGImage, left: Double, up: Double, context: CGContext) in
            context.draw(image, in: CGRect(x: (left - self.canvas.minX) * 2, y: whole.height - (self.canvas.maxY - up) * 2 - Double(image.height), width: Double(image.width), height: Double(image.height)))
        }
        draw(image, left, up, context)
        if let home = Desk.home, case let outside = windows.filter({ $0 !== home && !home.frame.contains($0.frame) }), !outside.isEmpty {
            // Glass shows what lies behind it. Beside the window that is nothing here, and macOS draws it grey. So these
            // are taken once more over plain ground. Shadows stay as they are, or the ground would show in them.
            let ground = ground()
            var numbers = (windows + [ground]).map { UnsafeRawPointer(bitPattern: UInt($0.windowNumber)) }
            guard let list = CFArrayCreate(nil, &numbers, numbers.count, nil), let backed = Self.manyWindows?(.null, list, 1 << 3)?.takeRetainedValue(), let second = Self.context(Int(whole.width), Int(whole.height)) else { return refuse("macOS gave no picture of the app's windows") }
            draw(backed, min(left, canvas.minX), max(up, canvas.maxY), second)
            for window in outside { Self.copySolid(window.frame.intersection(canvas).offsetBy(dx: -canvas.minX, dy: -canvas.maxY), from: second, to: context) }
        }
        problem = nil
        return context.makeImage()
    }

    /// As large as the picture and behind everything, in a shade that a window of this look usually lies on.
    private func ground() -> NSWindow {
        let window = Desk.ground ?? NSWindow(contentRect: canvas, styleMask: .borderless, backing: .buffered, defer: false)
        if Desk.ground == nil {
            window.isReleasedWhenClosed = false
            window.hasShadow = false
            window.backgroundColor = NSColor(white: Desk.setting("walk-dark") == "1" ? 0.17 : 0.93, alpha: 1)
            Desk.ground = window
        }
        if window.frame != canvas { window.setFrame(canvas, display: true) }
        window.orderBack(nil)
        return window
    }

    /// `part` in points from the upper left corner, downwards less than 0.
    private static func copySolid(_ part: CGRect, from source: CGContext, to target: CGContext) {
        guard let from = source.data?.assumingMemoryBound(to: UInt32.self), let to = target.data?.assumingMemoryBound(to: UInt32.self) else { return }
        let width = target.bytesPerRow / 4
        for y in max(0, Int(-part.maxY * 2))..<min(target.height, Int(-part.minY * 2)) {
            for at in (y * width + max(0, Int(part.minX * 2)))..<(y * width + min(target.width, Int(part.maxX * 2))) where to[at] >> 24 > 250 { to[at] = from[at] }
        }
    }

    private func refuse(_ why: String) -> CGImage? { problem = why; return nil }

    /// Everything solid has one colour. Even a window without content has buttons and an edge.
    private static func empty(_ image: CGImage) -> Bool {
        let (width, height) = (400, 260)
        guard let context = context(width, height), let data = context.data else { return true }
        context.interpolationQuality = .none
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        let pixels = UnsafeBufferPointer(start: data.bindMemory(to: UInt32.self, capacity: context.bytesPerRow / 4 * height), count: context.bytesPerRow / 4 * height)
        guard let first = pixels.first(where: { $0 >> 24 == 255 }) else { return true }
        return pixels.allSatisfy { $0 >> 24 != 255 || $0 == first }
    }

    /// Anything at all, even a shadow.
    private static func shows(_ image: CGImage) -> Bool {
        let (width, height) = (200, 130)
        guard let context = context(width, height), let data = context.data else { return false }
        context.interpolationQuality = .medium
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return UnsafeBufferPointer(start: data.bindMemory(to: UInt32.self, capacity: context.bytesPerRow / 4 * height), count: context.bytesPerRow / 4 * height).contains { $0 >> 24 > 0 }
    }

    nonisolated private static func context(_ width: Int, _ height: Int) -> CGContext? {
        CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    }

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

    // MARK: Files

    nonisolated static func write(_ image: CGImage, to file: URL) {
        try? NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])?.write(to: file)
    }

    nonisolated private static func read(_ file: URL) -> CGImage? {
        CGImageSourceCreateWithURL(file as CFURL, nil).flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) }
    }

    nonisolated static func brightness(_ image: CGImage) -> Double {
        guard let context = context(1, 1), let data = context.data else { return 0 }
        context.interpolationQuality = .medium
        context.draw(image, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        let pixel = data.bindMemory(to: UInt8.self, capacity: 4)
        return Double(Int(pixel[0]) + Int(pixel[1]) + Int(pixel[2])) / 765
    }

    /// Runs once after all parts, in a start of its own, on a folder with one folder per set. Materials
    /// differ by an invisible shade between two starts of the app, so pictures that look the same become
    /// one, and the reviewer can click everything that was used on that screen. Then writes them small.
    static func finish(_ folder: URL) -> Never {
        let sets = ((try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []).filter(\.hasDirectoryPath)
        // AVIF is about an eighth of the size of PNG here, and every current browser shows it.
        let small = (CGImageDestinationCopyTypeIdentifiers() as? [String] ?? []).contains("public.avif")
        for set in sets {
            let files = ((try? FileManager.default.contentsOfDirectory(at: set, includingPropertiesForKeys: nil)) ?? [])
                .filter { $0.pathExtension == "png" && !$0.lastPathComponent.hasPrefix("_") }.sorted { $0.path < $1.path }
            let reach = widen(files, in: set)
            let sketches = each(files) { read($0).flatMap { bytes($0, 97, 61) } ?? [] }
            var kept: [Int] = []
            var same: [String: String] = [:]
            for (i, file) in files.enumerated() {
                let twin = kept.first { alike(sketches[$0], sketches[i], within: 2) && alike(files[$0], file) }
                if twin == nil { kept.append(i) }
                same[file.lastPathComponent] = files[twin ?? i].lastPathComponent
            }
            let written = each(kept.map { files[$0] }) { !small || shrink($0) }
            let result: [String: Any] = ["same": same, "type": small && written.allSatisfy { $0 } ? "avif" : "png", "reach": reach]
            try? JSONSerialization.data(withJSONObject: result).write(to: set.appending(path: "pictures.json"))
        }
        exit(0)
    }

    /// The window stays in its place from picture to picture, so all pictures of a set get the size of the
    /// one that reaches furthest. Returns how far that is.
    nonisolated private static func widen(_ files: [URL], in set: URL) -> [Double] {
        let parts = ((try? FileManager.default.contentsOfDirectory(at: set, includingPropertiesForKeys: nil)) ?? []).filter { $0.lastPathComponent.hasPrefix("part-") }
        var reaches: [String: [Double]] = [:]
        for part in parts {
            let recording = (try? Data(contentsOf: part)).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
            reaches.merge(recording?["reaches"] as? [String: [Double]] ?? [:]) { $1 }
        }
        let none = [0.0, 0, 0, 0]
        let most = reaches.values.reduce(none) { zip($0, $1).map(max) }
        let all = reaches
        // The samples of a new component are no part of the flow, and keep their own size.
        _ = each(files.filter { !$0.lastPathComponent.hasPrefix("+") && (all[$0.lastPathComponent] ?? none) != most }) { file in
            let own = all[file.lastPathComponent] ?? none
            let more = zip(most, own).map { Int(($0 - $1) * 2) }
            guard let image = read(file), let context = context(image.width + more[0] + more[2], image.height + more[1] + more[3]) else { return }
            context.draw(image, in: CGRect(x: more[0], y: more[3], width: image.width, height: image.height))
            if let wide = context.makeImage() { write(wide, to: file) }
        }
        return most
    }

    nonisolated private static func shrink(_ file: URL) -> Bool {
        let target = file.deletingPathExtension().appendingPathExtension("avif")
        guard let image = read(file), let out = CGImageDestinationCreateWithURL(target as CFURL, "public.avif" as CFString, 1, nil) else { return false }
        CGImageDestinationAddImage(out, image, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
        return CGImageDestinationFinalize(out)
    }

    nonisolated private static func each<T: Sendable>(_ files: [URL], _ work: @Sendable (URL) -> T) -> [T] {
        nonisolated(unsafe) var results = [T?](repeating: nil, count: files.count)
        let lock = NSLock()
        DispatchQueue.concurrentPerform(iterations: files.count) { i in
            let result = autoreleasepool { work(files[i]) }
            lock.withLock { results[i] = result }
        }
        return results.map { $0! }
    }

    nonisolated private static func bytes(_ image: CGImage, _ width: Int, _ height: Int) -> [UInt8]? {
        guard let context = context(width, height), let data = context.data else { return nil }
        context.interpolationQuality = .medium
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return Array(UnsafeRawBufferPointer(start: data, count: context.bytesPerRow * height))
    }

    /// Nothing anybody could see is different.
    nonisolated static func same(_ a: CGImage, _ b: CGImage) -> Bool {
        guard a.width == b.width, a.height == b.height, let x = bytes(a, a.width, a.height), let y = bytes(b, b.width, b.height) else { return false }
        return alike(x, y, within: 2)
    }

    nonisolated private static func alike(_ a: URL, _ b: URL) -> Bool {
        guard let a = read(a), let b = read(b) else { return false }
        return same(a, b)
    }

    nonisolated private static func alike(_ a: [UInt8], _ b: [UInt8], within limit: Float) -> Bool {
        guard a.count == b.count, !a.isEmpty else { return false }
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
                if most > limit { return false }
            }
            return true
        } }
    }
}
