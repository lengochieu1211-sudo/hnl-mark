from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "android/scripts"))
from emulator_guard import focused_on, photo_count

package = "vn.hnl.xaydung.hnlmark.trial2584"
assert focused_on("  mCurrentFocus=Window{abc u0 " + package + "/vn.hnl.xaydung.hnlmark.MainActivity}", package)
assert not focused_on("mCurrentFocus=Window{abc u0 Application Not Responding: com.google.android.apps.nexuslauncher}", package)
assert not focused_on("mCurrentFocus=Window{abc u0 " + package + ".other/MainActivity}", package)
assert not focused_on("mCurrentFocus=null", package)
assert not focused_on("mFocusedApp=ActivityRecord{abc u0 " + package + "/MainActivity}", package)
assert not focused_on("mCurrentFocus=Window{abc u0 Application Not Responding: " + package + "}", package)
assert photo_count("HNLMark_1.jpg\nHNLMark_2.jpeg\nHNLMark_1.jpg\nfoo.jpg\nHNLMark_3.mp4\n") == 2
assert photo_count("ls: No such file or directory") == 0
print("PASS emulator guard: 8 assertions, focus vs ANR and distinct photo count")
