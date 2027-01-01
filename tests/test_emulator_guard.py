from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "android/scripts"))
from emulator_guard import focused_on, photo_count

package = "vn.hnl.xaydung.hnlmark.trial2599"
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

from emulator_guard import enabled_button_center, tap_enabled_button
def n(label, enabled="true", clickable="true", pkg=package, bounds="[10,20][110,120]", by="content-desc"):
    return f'<node package="{pkg}" {by}="{label}" enabled="{enabled}" clickable="{clickable}" bounds="{bounds}" />'
def xml(*nodes):
    return "<hierarchy>"+"".join(nodes)+"</hierarchy>"
assert enabled_button_center(xml(n("Chụp ảnh")),package,"Chụp ảnh") == (60,70)
assert enabled_button_center(xml(n("Chụp ảnh",by="text")),package,"Chụp ảnh") == (60,70)
assert enabled_button_center(xml(n("Chụp ảnh",enabled="false")),package,"Chụp ảnh") is None
assert enabled_button_center(xml(n("Chụp ảnh",clickable="false")),package,"Chụp ảnh") is None
assert enabled_button_center(xml(n("Chụp ảnh",pkg="other")),package,"Chụp ảnh") is None
assert enabled_button_center(xml(n("Chụp ảnh"),n("Chụp ảnh")),package,"Chụp ảnh") is None
assert enabled_button_center(xml(n("Chụp ảnh",bounds="[1,1][1,1]")),package,"Chụp ảnh") is None
assert enabled_button_center("<bad XML",package,"Chụp ảnh") is None
# Prove a disabled first read triggers wait, not another blind tap.
focus=SimpleNamespace(returncode=0,stdout="mCurrentFocus=Window{abc u0 "+package+"/MainActivity}")
ok=SimpleNamespace(returncode=0,stdout="")
disabled=SimpleNamespace(returncode=0,stdout=xml(n("Chụp ảnh",enabled="false")))
ready=SimpleNamespace(returncode=0,stdout=xml(n("Chụp ảnh")))
with patch("emulator_guard.adb",side_effect=[focus,ok,ok,disabled,focus,ok,ok,ready,focus,ok]) as mocked, patch("emulator_guard.time.sleep"):
    tap_enabled_button(package,"Chụp ảnh")
    calls=[c.args for c in mocked.call_args_list if c.args[:3]==("shell","input","tap")]
    assert calls==[("shell","input","tap","60","70")]
screen=(Path(__file__).resolve().parents[1]/"studio-ui/src/components/camera/CameraApkScreen.tsx").read_text()
assert "(mode==='photo'&&(!cameraReady||webRecovering))" in screen
print("PASS emulator guard: enabled exact app button, no blind second shutter; photo ready gate")
