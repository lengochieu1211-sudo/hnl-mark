"""Do not overwrite TEST84, TEST85, TEST86, TEST87 or the signed PROD app when testing Smart Scan.
Checks Gradle source configuration; the built APK manifest is a separate gate."""
from pathlib import Path
import re
from version_contract import assert_build_identity
r=Path(__file__).resolve().parents[1]
g=(r/'android/app/build.gradle').read_text()
assert_build_identity()
base=re.search(r"applicationId\s+'([^']+)'",g).group(1)
debug=re.search(r"applicationIdSuffix\s+'([^']+)'",g).group(1)
assert base=='vn.hnl.xaydung.hnlmark'
assert debug=='.trial2599'
assert base+debug not in [base,base+'.trial2584',base+'.trial2585',base+'.trial2586',base+'.trial2587',base+'.trial2598']
assert re.search(r"versionCode\s+2549\b",g)
assert re.search(r"versionName\s+'2\.5\.47'",g)
assert "resValue 'string', 'hnlmark_application_name', 'HNLMark STUDIO 99'" in g
assert "resValue 'string', 'hnlmark_application_name', 'HNL Mark'" in g
assert 'applicationIdSuffix' not in g.split('release {',1)[1].split('compileOptions',1)[0]
manifest=(r/'android/app/src/main/AndroidManifest.xml').read_text()
native=(r/'android/app/src/main/java/vn/hnl/xaydung/hnlmark/MainActivity.java').read_text()
assert 'android:authorities="${applicationId}.fileprovider"' in manifest
assert 'getPackageName()+".fileprovider"' in native
apk_ci=(r/'.github/workflows/android-apk.yml').read_text()
assert 'aapt" dump badging' in apk_ci and 'apksigner" verify --verbose --print-certs' in apk_ci
assert 'APK_IDENTITY.txt' in apk_ci and '$EXPECTED.fileprovider' in apk_ci
print('PASS release preparation source isolation: independent TEST package and label, unchanged PROD package, incremental version code.')
