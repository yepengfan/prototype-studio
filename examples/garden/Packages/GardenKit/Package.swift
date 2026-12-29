// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "GardenKit",
    platforms: [.iOS(.v17)],
    products: [.library(name: "GardenKit", targets: ["GardenKit"])],
    targets: [.target(name: "GardenKit", resources: [.process("Assets.xcassets")])]
)
