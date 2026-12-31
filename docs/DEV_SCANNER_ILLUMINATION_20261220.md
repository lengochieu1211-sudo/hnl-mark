# DEV Smart Scan — opt-in local shadow and neutral-paper enhancement
Date: 20/12/2026. Parent exact DEV 31866dc3e56498eee4d38bc9214784b25bca4c7b, 266 matching tracked blobs, 5/5 workflows success. main a12cb5859bf0b3b3ff5c4de51de5a88087fb8151 unchanged.

## Audit and decision
Existing `paper` maps luminance globally, so spatially uneven lighting leaves dark paper or destroys detail when increased globally. Keep all five old filters and defaults unchanged. Add two explicit, opt-in modes: **Khử bóng** and **Nền sáng giữ màu**. Do not apply automatically to ID cards, photos, existing scans or originals. Existing saved derivatives remain unchanged until the user selects a new filter and saves. No external service, OCR or AI reconstruction. DNS release reference was not accessible through GitHub API at this pass (404); implemented original HNL logic rather than claiming direct comparative benchmark.

## Implementation
- scannerEdits.ts: normalized tile grid, upper percentile of nearly neutral paper, confidence-weighted bilinear background, gain capped 1.8x or 2x, low confidence/very dark or colored regions excluded. Dark ink and color guarded, uniform RGB scaling without individual clipping. Bounded sampling and memory, cancel/yield during processing.
- documentScanner.ts: rectify original into pixel buffer first, apply optional illumination then existing manual color and sharpness; omit no-op neutral adjustment pass for new modes. Old preset calculation untouched.
- DocumentScannerScreen.tsx: two optional choices in existing filter list; same debounced true-render preview and stored filter/atomic export snapshot, existing restore validator automatically accepts them. No schema change.
- CI: dedicated synthetic pixel tests + existing full regression.

## Measurements (synthetic only, 480×640 fixture)
| Shadow | Background SD before | Shadow after | Clean-paper after |
|---|---:|---:|---:|
| smooth | 36.0 | 8.1 | 2.8 |
| diagonal | 24.4 | 4.3 | 1.7 |
| hard boundary | 53.5 | 14.5 | 5.9 |
| vignette | 24.9 | 4.4 | 2.1 |
Synthetic black text mean <42, QR-dark <14; red stamp channel ratio retained. Color photo interior/no reliable paper excluded, bright-page no-op, alpha preserved, normalized preview/export mean delta <3, abort and invalid-size covered. 21/21 dedicated scenarios PASS. 1.92 MP pure synthetic CPU smoke under 1s observed on host, not an Android runtime benchmark. Before/after comparison is generated from synthetic non-sensitive pixels, not a real ID photo.
Known limitations: hard shadow border may retain a narrow transition; severe underexposure, blown highlights, photo-heavy neutral imagery and faded pencil require real samples/manual comparison. Cannot recover missing detail; color-stamp preservation is synthetic evidence, not documentary authenticity.
APK debug identity unchanged pending user's explicit choice on separate TEST86 because TEST85 GitHub ephemeral debug keys differ per build. Do not uninstall prior app. Production applicationId, version, domain, permissions and signing unchanged. Physical Redmi Note 11 and real scan quality not verified. NOT Runtime Golden.
