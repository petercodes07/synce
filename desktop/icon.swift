import AppKit

let directory = URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent("Synce.iconset")
try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
for pointSize in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let size = pointSize * scale
        let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size,
                                      bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                      colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
        let unit = CGFloat(size) / 100
        NSColor(srgbRed: 0.14, green: 0.10, blue: 0.18, alpha: 1).setFill()
        NSBezierPath(roundedRect: NSRect(x: unit * 7, y: unit * 7, width: unit * 86, height: unit * 86),
                     xRadius: unit * 20, yRadius: unit * 20).fill()
        NSColor(srgbRed: 0.95, green: 0.66, blue: 0.81, alpha: 1).setFill()
        for (index, height) in [19.0, 43.0, 31.0, 15.0].enumerated() {
            let bar = NSRect(x: unit * CGFloat(24 + index * 14), y: unit * (50 - height / 2),
                             width: unit * 9, height: unit * height)
            NSBezierPath(roundedRect: bar, xRadius: unit * 4.5, yRadius: unit * 4.5).fill()
        }
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 2 ? "@2x" : ""
        let name = "icon_\(pointSize)x\(pointSize)\(suffix).png"
        try bitmap.representation(using: .png, properties: [:])!.write(to: directory.appendingPathComponent(name))
    }
}
