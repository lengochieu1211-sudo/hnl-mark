"""Fail closed if the disposable emulator cannot deliver input to HNL Mark."""
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

EVIDENCE = Path("android-smoke-evidence")

def focused_on(output, package):
    # A launcher/system ANR overlay must never count as application focus.
    lines = [line for line in output.splitlines() if "mCurrentFocus=" in line]
    return len(lines) == 1 and bool(re.fullmatch(
        r"\s*mCurrentFocus=Window\{[^\s}]+\s+u\d+\s+" + re.escape(package) + r"/[^\s}]+\}\s*", lines[0]))

def photo_count(output):
    # Toybox ls -ln: mode, links, uid, gid, bytes, date, time, filename.
    names = set()
    for line in output.splitlines():
        fields = line.split(maxsplit=7)
        if len(fields) != 8 or not fields[0].startswith("-"):
            continue
        size, name = fields[4], fields[7]
        if size.isdecimal() and int(size) > 0 and re.fullmatch(r"HNLMark_[^/\r\n]+\.(jpg|jpeg|png)", name, re.I):
            names.add(name)
    return len(names)

def enabled_button_center(xml, package, label):
    """Use actual accessibility bounds, not fixed screen coordinates.
    A missing, disabled, ambiguous or non-app node must never count as ready."""
    try:
        root = ET.fromstring(xml)
    except ET.ParseError:
        return None
    candidates = []
    for node in root.iter("node"):
        a = node.attrib
        if (a.get("package") != package or a.get("enabled") != "true"
                or a.get("clickable") != "true" or label not in
                (a.get("text", "").strip(), a.get("content-desc", "").strip())):
            continue
        match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", a.get("bounds", ""))
        if not match:
            continue
        x1, y1, x2, y2 = map(int, match.groups())
        if x2 > x1 and y2 > y1:
            candidates.append(((x1 + x2) // 2, (y1 + y2) // 2))
    return candidates[0] if len(candidates) == 1 else None

def tap_enabled_button(package, label):
    # A camera preview may be starting after returning from review.
    # UIAutomator observes the actual enabled button; no blind repeated shutter taps.
    point = None
    path = "/sdcard/hnl-smoke-window.xml"
    def check():
        nonlocal point
        focus = adb("shell", "dumpsys", "window")
        if focus.returncode or not focused_on(focus.stdout, package):
            return False
        if adb("shell", "rm", "-f", path).returncode:
            return False
        dump = adb("shell", "uiautomator", "dump", path)
        if dump.returncode:
            return False
        result = adb("shell", "cat", path)
        if result.returncode:
            return False
        point = enabled_button_center(result.stdout, package, label)
        return point is not None
    wait_for(check, "button-not-ready", attempts=12)
    require_focus(package)
    result = adb("shell", "input", "tap", str(point[0]), str(point[1]))
    if result.returncode:
        diagnostic("label-tap-failed")
        raise SystemExit("FAIL: enabled button tap failed")
    print("PASS: tapped enabled app button:", label, point)

def adb(*args):
    return subprocess.run(["adb", *args], capture_output=True, text=True, timeout=15)

def diagnostic(label):
    EVIDENCE.mkdir(exist_ok=True)
    for name, args in (("windows.txt", ("shell", "dumpsys", "window")),
                       ("logcat.txt", ("logcat", "-d", "-t", "1800"))):
        try:
            result = adb(*args)
            (EVIDENCE / (label + "-" + name)).write_text(result.stdout + result.stderr)
        except (OSError, subprocess.TimeoutExpired) as exc:
            print("Diagnostic unavailable:", exc)
    try:
        result = subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True, timeout=15)
        if result.returncode == 0:
            (EVIDENCE / (label + ".png")).write_bytes(result.stdout)
    except (OSError, subprocess.TimeoutExpired) as exc:
        print("Screenshot unavailable:", exc)

def wait_for(check, label, attempts=15):
    for _ in range(attempts):
        try:
            if check():
                return
        except (OSError, subprocess.TimeoutExpired) as exc:
            print("Transient adb check failure:", exc)
        time.sleep(1)
    diagnostic(label)
    raise SystemExit("FAIL: emulator guard " + label + "; see diagnostics")

def require_focus(package):
    def check():
        # API 35 "window windows" omits the DisplayContent mCurrentFocus.
        # The full dump includes it; visible windows or IME targets alone do not prove focus.
        result = adb("shell", "dumpsys", "window")
        return result.returncode == 0 and focused_on(result.stdout, package)
    wait_for(check, "app-not-focused")

def main():
    package = os.environ["HNL_TEST_PACKAGE"]
    action = sys.argv[1]
    if action in ("focus", "tap"):
        require_focus(package)
        if action == "tap":
            result = adb("shell", "input", "tap", *sys.argv[2:4])
            if result.returncode:
                diagnostic("tap-failed")
                raise SystemExit("FAIL: adb tap failed")
    elif action == "tap-label":
        tap_enabled_button(package, sys.argv[2])
    elif action == "photos":
        minimum = int(sys.argv[2])
        def check():
            result = adb("shell", "ls", "-ln", "/sdcard/Pictures/HNLMark")
            return result.returncode == 0 and photo_count(result.stdout) >= minimum
        wait_for(check, "missing-photos-" + str(minimum), attempts=25)
        print("PASS: at least", minimum, "distinct non-empty photo files exist")
    else:
        raise SystemExit("Unknown guard action")

if __name__ == "__main__":
    main()
