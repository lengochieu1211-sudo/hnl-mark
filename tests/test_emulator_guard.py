from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "android/scripts"))
from emulator_guard import focused_on, photo_count

package = "vn.hnl.xaydung.hnlmark.trial2585"
assert focused_on("  mCurrentFocus=Window{abc u0 " + package + "/vn.hnl.xaydung.hnlmark.MainActivity}", package)
assert not focused_on("mCurrentFocus=Window{abc u0 Application Not Responding: com.google.android.apps.nexuslauncher}", package)
assert not focused_on("mCurrentFocus=Window{abc u0 " + package + ".other/MainActivity}", package)
assert not focused_on("mCurrentFocus=null", package)
assert not focused_on("mFocusedApp=ActivityRecord{abc u0 " + package + "/MainActivity}", package)
assert not focused_on("mCurrentFocus=Window{abc u0 Application Not Responding: " + package + "}", package)
assert not focused_on("imeInputTarget in display# 0 Window{35e44e4 u0 "+package+"/vn.hnl.xaydung.hnlmark.MainActivity}", package)
assert not focused_on("mCurrentFocus=Window{abc u0 "+package+"/MainActivity}\nmCurrentFocus=Window{def u0 other/App}",package)
assert not focused_on("mCurrentFocus=Window{abc u0 Application Not Responding: "+package+"/MainActivity}",package)
def row(name,size=1024,mode="-rw-rw----"):
    return f"{mode} 1 10209 10209 {size} 2026-12-11 15:27 {name}"
assert photo_count("\n".join([row("HNLMark_1.jpg"),row("HNLMark_2.jpeg"),row("HNLMark_1.jpg"),row("foo.jpg"),row("HNLMark_3.mp4"),row("HNLMark_empty.jpg",0),row("HNLMark_dir.jpg",1024,"drwxrwx---")])) == 2
assert photo_count("ls: No such file or directory") == 0
from unittest.mock import patch
import subprocess
from emulator_guard import require_focus
from types import SimpleNamespace
with patch("emulator_guard.adb",return_value=SimpleNamespace(returncode=0,stdout="mCurrentFocus=Window{abc u0 "+package+"/MainActivity}")) as adb:
    require_focus(package)
    adb.assert_called_once_with("shell","dumpsys","window")
print("PASS emulator guard: full API35 dump, reject ambiguous/ANR/IME-only focus, distinct non-empty files")
