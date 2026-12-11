"""Fail closed if the disposable emulator cannot deliver input to HNL Mark."""
import os
import re
import subprocess
import sys
import time
from pathlib import Path

EVIDENCE = Path("android-smoke-evidence")

def focused_on(output, package):
    # A launcher/system ANR overlay must never count as application focus.
    lines = [line for line in output.splitlines() if "mCurrentFocus=" in line]
    return len(lines) == 1 and bool(re.search(r"\bu\d+\s+" + re.escape(package) + r"/[^\s}]+", lines[0]))

def photo_count(output):
    return len({line.strip() for line in output.splitlines()
                if re.fullmatch(r"HNLMark_[^/\r\n]+\.(jpg|jpeg|png)", line.strip(), re.I)})

def adb(*args):
    return subprocess.run(["adb", *args], capture_output=True, text=True, timeout=15)

def diagnostic(label):
    EVIDENCE.mkdir(exist_ok=True)
    for name, args in (("windows.txt", ("shell", "dumpsys", "window", "windows")),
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
        if check():
            return
        time.sleep(1)
    diagnostic(label)
    raise SystemExit("FAIL: emulator guard " + label + "; see diagnostics")

def require_focus(package):
    def check():
        result = adb("shell", "dumpsys", "window", "windows")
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
    elif action == "photos":
        minimum = int(sys.argv[2])
        def check():
            result = adb("shell", "ls", "-1", "/sdcard/Pictures/HNLMark")
            return result.returncode == 0 and photo_count(result.stdout) >= minimum
        wait_for(check, "missing-photos-" + str(minimum), attempts=25)
        print("PASS: at least", minimum, "distinct photo files exist")
    else:
        raise SystemExit("Unknown guard action")

if __name__ == "__main__":
    main()
