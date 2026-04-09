// swift-tools-version: 6.1

import PackageDescription

let package = Package(
  name: "MacOSHelper",
  platforms: [
    .macOS(.v14),
  ],
  products: [
    .executable(name: "MacOSHelper", targets: ["MacOSHelper"]),
  ],
  targets: [
    .executableTarget(
      name: "MacOSHelper",
      linkerSettings: [
        .linkedFramework("AppKit"),
        .linkedFramework("ApplicationServices"),
        .linkedFramework("AVFoundation"),
        .linkedFramework("CoreGraphics"),
        .linkedFramework("Vision"),
      ]
    ),
  ]
)
