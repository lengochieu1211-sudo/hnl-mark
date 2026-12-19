# DEV – Smart Scan automatic shutter (20/12/2026)

## Source / audit
- Parent exact GitHub DEV 539726ccbac07f03a8b36f30c7b7cb2242384ca9; all 261 tracked blob hashes verified.
- Parent GitHub static, source checkpoint, APK, emulator: 4/4 SUCCESS. MAIN a12cb5859bf0b3b3ff5c4de51de5a88087fb8151 unchanged.
- DNScanner v1.0.1 reference: stable-quad dwell, motion estimation, auto/manual shutter. HNL uses an independent TypeScript implementation; no reference source/assets copied. CameraX is not ported; Web/PWA and Android WebView share existing MediaStream architecture.
- Prior CCCD layout / exact physical PDF geometry retained.

## Implementation
- Auto is explicit opt-in, defaults OFF each camera session; disabled for multi-document per frame. Manual single/continuous shutter remains available.
- Dedicated pure scannerAutoCapture.ts: sample normalized luminance scene signature, interior contrast / Laplacian high-frequency detail / edge fraction (exclude desk and card border), under/overexposure, reject small or clipped four-corner estimates.
- Three consecutive agreeing samples + at least 900 ms stable dwell, individual corner/scene-change limits and max gap. Faster 500 ms scheduling only if detector completes <=130 ms while auto is enabled; slow-device backoff retained.
- Reject duplicate video timestamps, pause during zoom/focus/pinch/exposure, storage busy, background, camera switch, and finishing. Turn off auto on background, switching to multiple docs, save failure, or closing.
- Auto requests current geometry and sample <1 s old. Recheck the actual frozen original raster before enqueue: no motion/blur mismatch. All captures use existing persist-first JPEG/IndexedDB queue; auto never discards originals after enqueue.
- After enqueue, latch remains until two new detector misses with visible scene change (when a captured signature exists). This is per document presence, not biometric/content deduplication. Reintroducing a document after deliberate removal can capture it again. If a similar background makes removal ambiguous, manual shutter remains available. No auto on blank/low-detail paper: manual remains available.
- No settings/storage schema/domain/applicationId/version change. No production deploy.

## Acceptance limits
- Synthetic quality and state-machine tests include sharp/text, blur, light, noise, clipping, small quad, motion, monotonic dwell, duplicate latch, rearm, invalid actual raster, pauses and queue/manual wiring. Thresholds require real Android camera tuning; quality score is a heuristic, not OCR/identity assurance.
- Existing CI preserved. Runtime automation does not certify physical camera autofocus or actual scan auto behavior on Redmi; do not call Runtime Golden until real-device verification.
- Local test run: 114/114 workflow commands PASS on final source. The new test also exercises actual HNL R65 with synthetic paper, blank paper and empty scene. In the local sample benchmark, quality sampling averaged 0.17–0.24 ms at 320 × 240 (excludes detector, shutter, device latency).
