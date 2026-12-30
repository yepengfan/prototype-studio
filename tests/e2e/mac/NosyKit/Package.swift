// swift-tools-version: 6.0
import PackageDescription

let package = Package(name: "NosyKit", platforms: [.macOS(.v15)], products: [.library(name: "NosyKit", targets: ["NosyKit"])], targets: [.target(name: "NosyKit")])
