import Foundation
import CoreGraphics
import AppKit
import ApplicationServices

func checkFailsafe(expected: CGPoint? = nil, releaseAt: CGPoint? = nil) {
    // 1. Global Esc key check (keyCode 53) — works even when Terminal is not focused!
    if CGEventSource.keyState(.combinedSessionState, key: 53) {
        if let pt = releaseAt,
           let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: pt, mouseButton: .left) {
            up.post(tap: .cghidEventTap)
        }
        fputs("FAILSAFE: 检测到按下 Esc 键，已立即中止！\n", stderr)
        exit(42)
    }
    if let loc = CGEvent(source: nil)?.location {
        // 2. Top-left corner failsafe
        if loc.x < 12 && loc.y < 12 {
            if let pt = releaseAt,
               let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: pt, mouseButton: .left) {
                up.post(tap: .cghidEventTap)
            }
            fputs("FAILSAFE: 检测到鼠标移至屏幕左上角，已立即中止！\n", stderr)
            exit(42)
        }
        // 3. User mouse-wiggle detection: if user moved mouse > 45px away from expected point, let go immediately!
        if let exp = expected {
            let dx = loc.x - exp.x
            let dy = loc.y - exp.y
            if hypot(dx, dy) > 45 {
                if let pt = releaseAt,
                   let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: pt, mouseButton: .left) {
                    up.post(tap: .cghidEventTap)
                }
                fputs("FAILSAFE: 检测到你主动移动了鼠标，已立刻松开并中止！\n", stderr)
                exit(42)
            }
        }
    }
}

func moveAndClick(x: Double, y: Double) {
    checkFailsafe()
    let pt = CGPoint(x: x, y: y)
    CGWarpMouseCursorPosition(pt)
    if let move = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: pt, mouseButton: .left) {
        move.post(tap: .cghidEventTap)
    }
    usleep(70_000)
    checkFailsafe()
    if let down = CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: pt, mouseButton: .left),
       let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: pt, mouseButton: .left) {
        down.post(tap: .cghidEventTap)
        usleep(60_000)
        up.post(tap: .cghidEventTap)
    }
}

func smoothDrag(x1: Double, y1: Double, x2: Double, y2: Double, steps: Int = 22) {
    checkFailsafe()
    let start = CGPoint(x: x1, y: y1)
    let end = CGPoint(x: x2, y: y2)
    CGWarpMouseCursorPosition(start)
    if let move = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: start, mouseButton: .left) {
        move.post(tap: .cghidEventTap)
    }
    usleep(60_000)
    checkFailsafe(expected: start)
    if let down = CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: start, mouseButton: .left) {
        down.post(tap: .cghidEventTap)
    }
    usleep(40_000)
    let totalSteps = max(5, steps)
    var lastPt = start
    for i in 1...totalSteps {
        checkFailsafe(expected: lastPt, releaseAt: lastPt)
        let t = Double(i) / Double(totalSteps)
        let cx = x1 + (x2 - x1) * t
        let cy = y1 + (y2 - y1) * t
        let pt = CGPoint(x: cx, y: cy)
        if let drag = CGEvent(mouseEventSource: nil, mouseType: .leftMouseDragged, mouseCursorPosition: pt, mouseButton: .left) {
            drag.post(tap: .cghidEventTap)
        }
        lastPt = pt
        usleep(18_000)
    }
    // Hold briefly at the end so iOS does not trigger inertial fling scrolling
    usleep(140_000)
    checkFailsafe(expected: lastPt, releaseAt: lastPt)
    if let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: end, mouseButton: .left) {
        up.post(tap: .cghidEventTap)
    }
}

func sendKey(keyCode: CGKeyCode, flags: CGEventFlags = []) {
    checkFailsafe()
    let src = CGEventSource(stateID: .hidSystemState)
    let useCmd = flags.contains(.maskCommand)
    if useCmd {
        if let cmdDown = CGEvent(keyboardEventSource: src, virtualKey: 55, keyDown: true) {
            cmdDown.flags = .maskCommand
            cmdDown.post(tap: .cghidEventTap)
        }
        usleep(70_000)
    }
    if let down = CGEvent(keyboardEventSource: src, virtualKey: keyCode, keyDown: true),
       let up = CGEvent(keyboardEventSource: src, virtualKey: keyCode, keyDown: false) {
        down.flags = flags
        up.flags = flags
        down.post(tap: .cghidEventTap)
        usleep(60_000)
        up.post(tap: .cghidEventTap)
    }
    if useCmd {
        usleep(60_000)
        if let cmdUp = CGEvent(keyboardEventSource: src, virtualKey: 55, keyDown: false) {
            cmdUp.flags = []
            cmdUp.post(tap: .cghidEventTap)
        }
    }
}

func copyToClipboard(_ text: String) {
    let pb = NSPasteboard.general
    pb.clearContents()
    pb.setString(text, forType: .string)
}

func findIphoneMirroringPID() -> pid_t? {
    for app in NSWorkspace.shared.runningApplications {
        if app.bundleIdentifier == "com.apple.ScreenContinuity" {
            return app.processIdentifier
        }
    }
    return nil
}

func getIphoneWindowBounds() -> (CGRect, Int)? {
    guard let pid = findIphoneMirroringPID() else { return nil }
    guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
        return nil
    }
    var best: (CGRect, Int)? = nil
    var bestArea: CGFloat = 0
    for info in list {
        guard let ownerPID = info[kCGWindowOwnerPID as String] as? pid_t, ownerPID == pid else { continue }
        let winID = (info[kCGWindowNumber as String] as? Int) ?? 0
        if let dict = info[kCGWindowBounds as String] as? NSDictionary, let rect = CGRect(dictionaryRepresentation: dict) {
            let area = rect.width * rect.height
            if rect.width >= 200 && rect.height >= 400 && area > bestArea {
                best = (rect, winID)
                bestArea = area
            }
        }
    }
    return best
}

func moveIphoneWindow(to x: Double, y: Double) -> Bool {
    guard let pid = findIphoneMirroringPID() else { return false }
    let appElem = AXUIElementCreateApplication(pid)
    var value: CFTypeRef?
    let err = AXUIElementCopyAttributeValue(appElem, kAXWindowsAttribute as CFString, &value)
    guard err == .success, let windows = value as? [AXUIElement], let win = windows.first else {
        return false
    }
    var pt = CGPoint(x: x, y: y)
    guard let posVal = AXValueCreate(.cgPoint, &pt) else { return false }
    return AXUIElementSetAttributeValue(win, kAXPositionAttribute as CFString, posVal) == .success
}

let args = CommandLine.arguments
if args.count < 2 {
    fputs("Usage: mac_input <check-perm|pos|click x y|paste text|clear-and-paste text|key enter|backspace|esc>\n", stderr)
    exit(1)
}

switch args[1] {
case "check-perm":
    let trusted = AXIsProcessTrusted()
    print(trusted ? "granted" : "denied")

case "pos":
    if let loc = CGEvent(source: nil)?.location {
        print("\(Int(loc.x.rounded())),\(Int(loc.y.rounded()))")
    } else {
        fputs("Error: could not read mouse location\n", stderr)
        exit(1)
    }

case "click":
    guard args.count >= 4, let x = Double(args[2]), let y = Double(args[3]) else {
        fputs("Usage: mac_input click <x> <y>\n", stderr)
        exit(1)
    }
    moveAndClick(x: x, y: y)

case "drag":
    guard args.count >= 6,
          let x1 = Double(args[2]), let y1 = Double(args[3]),
          let x2 = Double(args[4]), let y2 = Double(args[5]) else {
        fputs("Usage: mac_input drag <x1> <y1> <x2> <y2> [steps]\n", stderr)
        exit(1)
    }
    let steps = (args.count >= 7 ? Int(args[6]) : nil) ?? 22
    smoothDrag(x1: x1, y1: y1, x2: x2, y2: y2, steps: steps)

case "paste":
    guard args.count >= 3 else {
        fputs("Usage: mac_input paste <text>\n", stderr)
        exit(1)
    }
    copyToClipboard(args[2])
    usleep(220_000)
    sendKey(keyCode: 9, flags: .maskCommand) // Cmd+V

case "clear-and-paste":
    guard args.count >= 3 else {
        fputs("Usage: mac_input clear-and-paste <text>\n", stderr)
        exit(1)
    }
    sendKey(keyCode: 0, flags: .maskCommand) // Cmd+A
    usleep(80_000)
    sendKey(keyCode: 51) // Backspace
    usleep(80_000)
    copyToClipboard(args[2])
    usleep(220_000)
    sendKey(keyCode: 9, flags: .maskCommand) // Cmd+V

case "key":
    guard args.count >= 3 else { exit(1) }
    switch args[2].lowercased() {
    case "enter", "return":
        sendKey(keyCode: 36)
    case "backspace", "delete":
        sendKey(keyCode: 51)
    case "esc", "escape":
        sendKey(keyCode: 53)
    default:
        fputs("Unknown key: \(args[2])\n", stderr)
        exit(1)
    }

case "get-iphone-win":
    if let (r, winID) = getIphoneWindowBounds() {
        print("\(Int(r.origin.x.rounded())),\(Int(r.origin.y.rounded())),\(Int(r.width.rounded())),\(Int(r.height.rounded())),\(winID)")
    } else {
        fputs("NOT_FOUND\n", stderr)
        exit(1)
    }

case "move-iphone-win":
    guard args.count >= 4, let x = Double(args[2]), let y = Double(args[3]) else {
        fputs("Usage: mac_input move-iphone-win <x> <y>\n", stderr)
        exit(1)
    }
    let ok = moveIphoneWindow(to: x, y: y)
    print(ok ? "ok" : "failed")

default:
    fputs("Unknown command: \(args[1])\n", stderr)
    exit(1)
}
