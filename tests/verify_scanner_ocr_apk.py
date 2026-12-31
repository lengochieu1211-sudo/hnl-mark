"""Verify the actual signed APK ZIP, after aapt/Gradle asset processing."""
import hashlib
import json
import os
import sys
import zipfile
prefix='assets/www/studio/'
required={'worker.min.js','worker.min.js.LICENSE.txt','TESSERACT_JS_LICENSE.md',
          'TESSERACT_CORE_LICENSE.txt','tesseract-core-lstm.wasm.js',
          'tesseract-core-simd-lstm.wasm.js','vie.traineddata','eng.traineddata'}
with zipfile.ZipFile(sys.argv[1]) as apk:
    manifest=json.loads(apk.read(prefix+'ocr/manifest.json'))
    assert required==set(manifest),set(manifest)
    for name in sorted(required):
        data=apk.read(prefix+'ocr/'+name)
        assert len(data)==manifest[name]['bytes'],name
        assert hashlib.sha256(data).hexdigest()==manifest[name]['sha256'],name
        if name.endswith('.traineddata'):
            assert not data.startswith(b'\x1f\x8b'),name
        print('PASS APK OCR asset',name,len(data))
    assert apk.read(prefix+'ocr/NOTICE.txt')
    sha=os.environ.get('GITHUB_SHA')
    if sha:
        assert any(sha.encode() in apk.read(name) for name in apk.namelist()
                   if name.startswith(prefix+'assets/') and name.endswith('.js')),sha
        print('PASS APK exact embedded HEAD',sha)
    print('PASS all eight OCR assets present and SHA256 verified after Android packaging')
