import AppKit
import ApplicationServices
import AVFoundation
import CoreGraphics
import Foundation
import Vision

struct PermissionState: Codable {
    let screenRecording: String
    let accessibility: String
    let microphone: String
}

struct StatusPayload: Codable {
    let permissions: PermissionState
    let frontmostApp: String
}

struct OCRPayload: Codable {
    let text: String
    let confidence: Double
}

func printJSON<T: Encodable>(_ value: T) throws {
    let encoder = JSONEncoder()
    let data = try encoder.encode(value)
    if let string = String(data: data, encoding: .utf8) {
        FileHandle.standardOutput.write(Data(string.utf8))
    }
}

func permissionLabel(from status: AVAuthorizationStatus) -> String {
    switch status {
    case .authorized:
        return "granted"
    case .denied, .restricted:
        return "denied"
    case .notDetermined:
        return "unknown"
    @unknown default:
        return "unknown"
    }
}

func screenPermissionLabel() -> String {
    return CGPreflightScreenCaptureAccess() ? "granted" : "unknown"
}

func accessibilityPermissionLabel() -> String {
    return AXIsProcessTrusted() ? "granted" : "denied"
}

func frontmostAppName() -> String {
    NSWorkspace.shared.frontmostApplication?.localizedName ?? "Unknown"
}

func speak(_ text: String) {
    let synthesizer = NSSpeechSynthesizer()
    synthesizer.startSpeaking(text)

    while synthesizer.isSpeaking {
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
    }
}

func recognizeText(imagePath: String) throws -> OCRPayload {
    let url = URL(fileURLWithPath: imagePath)
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true

    let handler = VNImageRequestHandler(url: url, options: [:])
    try handler.perform([request])

    let observations = request.results ?? []
    let strings = observations.compactMap { observation in
        observation.topCandidates(1).first?.string
    }
    let confidence = observations
        .compactMap { observation in
            observation.topCandidates(1).first?.confidence
        }
        .reduce(0, +)

    let averageConfidence = observations.isEmpty ? 0 : Double(confidence) / Double(observations.count)
    return OCRPayload(text: strings.joined(separator: "\n"), confidence: averageConfidence)
}

let arguments = CommandLine.arguments

guard arguments.count >= 2 else {
    fputs("Missing command\n", stderr)
    exit(1)
}

switch arguments[1] {
case "status":
    let payload = StatusPayload(
        permissions: PermissionState(
            screenRecording: screenPermissionLabel(),
            accessibility: accessibilityPermissionLabel(),
            microphone: permissionLabel(from: AVCaptureDevice.authorizationStatus(for: .audio))
        ),
        frontmostApp: frontmostAppName()
    )
    try printJSON(payload)
case "speak":
    guard let textIndex = arguments.firstIndex(of: "--text"), arguments.count > textIndex + 1 else {
        fputs("Missing --text\n", stderr)
        exit(1)
    }
    speak(arguments[textIndex + 1])
    try printJSON(["ok": true])
case "ocr":
    guard let imageIndex = arguments.firstIndex(of: "--image"), arguments.count > imageIndex + 1 else {
        fputs("Missing --image\n", stderr)
        exit(1)
    }
    try printJSON(recognizeText(imagePath: arguments[imageIndex + 1]))
default:
    fputs("Unknown command\n", stderr)
    exit(1)
}
