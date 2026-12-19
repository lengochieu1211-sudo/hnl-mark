# DEV – Smart Scan: multi-person CCCD printing and live corner stabilization

## Source and scope
- Parent GitHub DEV: 76fb669c05a43e1d11629a12c925dadf3f2fbf10 (258 tracked blobs verified against GitHub tree).
- Version unchanged: 2.5.47-studio, Android versionCode 2548 / TEST84 package. No production / package ID / storage schema change.
- Reference: DNScanner v1.0.1, https://github.com/daongocsac/Scanner/releases/tag/v1.0.1 ; prior technical audit https://github.com/lengochieu1211-sudo/hnl-mark/issues/6.
- Independent HNL implementation, no DNScanner source/assets copied. No LICENSE was present in reviewed reference tree.

## Changes
1. Explicit exact-size CCCD mode independent of generic two-up PDF mode.
2. 1 or 2 faces per person, 1–8 people per sheet, up to 3 person columns; pair horizontal/vertical; nine alignment combinations; separate face/person gaps and optional four margins. The configured layout is rejected if the actual cards cannot fit. Partial final sheets are aligned using their actual row sizes. Two-face mode rejects odd counts rather than silently mixing people. Input order is library display order (front/back per person).
3. Real JPEG preview for already processed cards, labelled placeholders for unprocessed cards. Same PDF-point geometry is used for preview and PDF; no new storage or network access. Printer must use Actual size / 100%.
4. Existing generic one/two image PDF mode and legacy idCardPrintLayout API preserved.
5. Live edges: reject single-corner outliers, small-jitter deadband, adaptive blending. Drop snapshot immediately on missed detection and reset tracker when raster, zoom, exposure, camera, or document type changes. Capture uses the latest confirmed raw quad, not delayed animation coordinates. Manual camera and source-first queue preserved. No auto shutter yet; offline detector revision stays R65.

## Evidence / limits
- Local CI command list: 113/113 command success including TypeScript/lint, Vite build, existing detector/backup/video cases and new test_scanner_id_layout.cjs (56 geometry scenarios, PDF draw matrices, invalid input).
- Real writer PDF (synthetic RGB JPEG cards): four layouts, each 2 A4 pages, rendered with MuPDF, all eight pages decoded; card footprints measured 85.60 x 53.98 mm within 0.01 mm.
- Local Chromium launch unavailable (missing browser executable; package installation returned 503). Mobile layout interactions and actual CameraX/WebView runtime not certified; no Runtime Golden claim.
- Real camera anti-jitter and speed improvements must be measured on Android. New auto shutter, local illumination correction, camera feed motion gate, typed per-person metadata, PDF viewer and real-document ground truth remain future work.
