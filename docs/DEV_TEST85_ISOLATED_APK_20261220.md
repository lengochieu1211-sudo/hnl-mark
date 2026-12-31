# HNL Mark DEV TEST85 — isolated Smart Scan test APK
Date: 20/12/2026. User authorized continuation after identifying a debug certificate mismatch.

- Base DEV bb46830e8b3be5d190c0605699414294382fff3b, all 264 GitHub tracked blob hashes verified. All 4 parent GitHub workflows SUCCESS (50549995044, 50549994991, 50549995096, 50549995027).
- Prior builds 539726c and bb46830 share `vn.hnl.xaydung.hnlmark.trial2584` but have different debug signing certificates. In-place update would be rejected. Never uninstall old TEST84 to force installation.
- Isolate TEST85: debug suffix `.trial2585`, label HNLMark STUDIO 85. Release applicationId `vn.hnl.xaydung.hnlmark`, versionCode 2548, versionName 2.5.47, release label, signing configuration, namespace, permissions, Web domain unchanged. No scanner behavior changes, no schema change, no PROD deploy. No replacement production key.
- Test APK has separate app-internal storage; it does not automatically inherit TEST84 or PROD data. Use verified ZIP backup/restore only if desired; no automatic copying or deletion of user data.
- Updated hardcoded test identity assertions to TEST85 and add explicit source isolation regression; emulator derives actual test package from Gradle. Added APK workflow official aapt manifest/package/label/FileProvider and apksigner verification before artifact publication. Embedded commit must also be checked after download.
- Future DEV builds must use a stable approved TEST-only signing approach or increment isolated test suffix with user approval; do not alter PROD signing.
- Parent CCCD layout and automatic shutter retained: 56 layout scenarios, optional one-document auto shutter, motion/quality gate, duplicate latch, original-first persistence. Physical device verification still outstanding.

## Local verification
- Full CI command sweep: 115/115 PASS, 0 FAIL.
- Official APK signature and manifest checks remain CI runtime gates.
