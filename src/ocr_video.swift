import Foundation
import AVFoundation
import Vision
import ImageIO
import CoreGraphics

struct OCRLineResult: Codable {
    let text: String
    let count: Int
    let maxConfidence: Float
    let cx: Double
    let cy: Double
}

struct OCROutput: Codable {
    let source: String
    let framesProcessed: Int
    let uniqueLines: [OCRLineResult]
}

func upscaleIfSmall(_ cgImage: CGImage) -> CGImage {
    // Upscale narrow screenshots (e.g. iPhone Mirroring crops) 2x for sharper small CJK text
    guard cgImage.width < 1200 else { return cgImage }
    let newW = cgImage.width * 2
    let newH = cgImage.height * 2
    let colorSpace = cgImage.colorSpace ?? CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: newW,
        height: newH,
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return cgImage }
    ctx.interpolationQuality = .high
    ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: newW, height: newH))
    return ctx.makeImage() ?? cgImage
}

func recognizeText(in cgImage: CGImage) -> [(String, Float, Double, Double)] {
    let targetImage = upscaleIfSmall(cgImage)
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["zh-Hans", "en-US"]
    request.usesLanguageCorrection = true

    let handler = VNImageRequestHandler(cgImage: targetImage, options: [:])
    do {
        try handler.perform([request])
    } catch {
        fputs("OCR error: \(error.localizedDescription)\n", stderr)
        return []
    }

    guard let observations = request.results else { return [] }
    var results: [(String, Float, Double, Double)] = []
    for obs in observations {
        if let candidate = obs.topCandidates(1).first {
            let trimmed = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                let box = obs.boundingBox
                let cx = Double(box.midX)
                let cy = Double(1.0 - box.midY)
                results.append((trimmed, candidate.confidence, cx, cy))
            }
        }
    }
    return results
}

func loadCGImage(from url: URL) -> CGImage? {
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(src, 0, nil)
}

func processVideo(url: URL, fps: Double) -> (Int, [String: (Int, Float, Double, Double)]) {
    let asset = AVURLAsset(url: url)
    let durationSec = CMTimeGetSeconds(asset.duration)
    guard durationSec.isFinite && durationSec > 0 else {
        fputs("Error: could not read video duration for \(url.path)\n", stderr)
        return (0, [:])
    }

    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.requestedTimeToleranceBefore = CMTime(seconds: 0.15, preferredTimescale: 600)
    generator.requestedTimeToleranceAfter = CMTime(seconds: 0.15, preferredTimescale: 600)

    let step = max(0.1, 1.0 / fps)
    let totalFrames = max(1, Int(ceil(durationSec / step)))
    var stats: [String: (Int, Float, Double, Double)] = [:]
    var processed = 0

    var t: Double = 0.0
    while t <= durationSec {
        let cmTime = CMTime(seconds: t, preferredTimescale: 600)
        if let cgImage = try? generator.copyCGImage(at: cmTime, actualTime: nil) {
            processed += 1
            let lines = recognizeText(in: cgImage)
            for (text, conf, cx, cy) in lines {
                if let prev = stats[text] {
                    stats[text] = (prev.0 + 1, max(prev.1, conf), cx, cy)
                } else {
                    stats[text] = (1, conf, cx, cy)
                }
            }
            if processed % 10 == 0 || processed == totalFrames {
                fputs("\r[OCR] \(url.lastPathComponent): \(processed)/\(totalFrames) 帧 (已识别 \(stats.count) 条不重复文本)", stderr)
            }
        }
        t += step
    }
    fputs("\n", stderr)
    return (processed, stats)
}

func processImageFiles(urls: [URL]) -> (Int, [String: (Int, Float, Double, Double)]) {
    var stats: [String: (Int, Float, Double, Double)] = [:]
    var processed = 0
    for (idx, url) in urls.enumerated() {
        if let cgImage = loadCGImage(from: url) {
            processed += 1
            let lines = recognizeText(in: cgImage)
            for (text, conf, cx, cy) in lines {
                if let prev = stats[text] {
                    stats[text] = (prev.0 + 1, max(prev.1, conf), cx, cy)
                } else {
                    stats[text] = (1, conf, cx, cy)
                }
            }
            fputs("\r[OCR] 图片进度: \(idx + 1)/\(urls.count) (已识别 \(stats.count) 条不重复文本)", stderr)
        }
    }
    fputs("\n", stderr)
    return (processed, stats)
}

// Parse CLI args: ocr_video <path> [--fps 1.5]
let args = CommandLine.arguments
if args.count < 2 {
    fputs("Usage: ocr_video <video_or_image_or_folder> [--fps 1.5]\n", stderr)
    exit(1)
}

let inputPath = args[1]
var fps: Double = 1.5
if let fpsIdx = args.firstIndex(of: "--fps"), fpsIdx + 1 < args.count, let v = Double(args[fpsIdx + 1]), v > 0 {
    fps = v
}

let url = URL(fileURLWithPath: inputPath)
let fm = FileManager.default
var isDir: ObjCBool = false
guard fm.fileExists(atPath: inputPath, isDirectory: &isDir) else {
    fputs("Error: file not found: \(inputPath)\n", stderr)
    exit(1)
}

let imageExts: Set<String> = ["png", "jpg", "jpeg", "heic", "webp", "bmp", "tiff"]
let videoExts: Set<String> = ["mov", "mp4", "m4v"]

var framesProcessed = 0
var stats: [String: (Int, Float, Double, Double)] = [:]

if isDir.boolValue {
    let contents = (try? fm.contentsOfDirectory(at: url, includingPropertiesForKeys: nil)) ?? []
    let imgs = contents.filter { imageExts.contains($0.pathExtension.lowercased()) }.sorted { $0.lastPathComponent < $1.lastPathComponent }
    let vids = contents.filter { videoExts.contains($0.pathExtension.lowercased()) }.sorted { $0.lastPathComponent < $1.lastPathComponent }
    if !imgs.isEmpty {
        let (p, s) = processImageFiles(urls: imgs)
        framesProcessed += p
        for (k, v) in s {
            if let prev = stats[k] { stats[k] = (prev.0 + v.0, max(prev.1, v.1), v.2, v.3) } else { stats[k] = v }
        }
    }
    for vid in vids {
        let (p, s) = processVideo(url: vid, fps: fps)
        framesProcessed += p
        for (k, v) in s {
            if let prev = stats[k] { stats[k] = (prev.0 + v.0, max(prev.1, v.1), v.2, v.3) } else { stats[k] = v }
        }
    }
} else {
    let ext = url.pathExtension.lowercased()
    if imageExts.contains(ext) {
        (framesProcessed, stats) = processImageFiles(urls: [url])
    } else {
        (framesProcessed, stats) = processVideo(url: url, fps: fps)
    }
}

let sortedLines = stats.map { OCRLineResult(text: $0.key, count: $0.value.0, maxConfidence: $0.value.1, cx: $0.value.2, cy: $0.value.3) }
    .sorted { $0.cy < $1.cy }

let output = OCROutput(source: inputPath, framesProcessed: framesProcessed, uniqueLines: sortedLines)
let encoder = JSONEncoder()
encoder.outputFormatting = [.prettyPrinted]
if let data = try? encoder.encode(output), let json = String(data: data, encoding: .utf8) {
    print(json)
}
