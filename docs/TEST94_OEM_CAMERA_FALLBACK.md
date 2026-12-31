# TEST94 – Camera gốc khi Android không cấp góc rộng
- User reports TEST93 still cannot use ultra-wide on Redmi Note 11. Root cause not confirmed until device diagnostics. Public Camera2/WebView cannot enumerate hidden OEM-only lenses.
- Keep TEST93 real lens paths, no spoofed <1× or hard-coded hidden IDs. Hide a one-choice selector on APK; show 1× for normal when alternate lenses exist.
- If direct wide is unavailable or fails, explicit Camera gốc opens Android's ACTION_IMAGE_CAPTURE through the already-existing scanner camera capture input/FileProvider. User picks available lens in OEM UI. HNL suspends preview, receives actual JPEG, respects image orientation/aspect/quality and uses the normal stamped local save flow. No automatic OEM launch, no new permissions, no network.
- OEM UI may itself omit wide in capture-intent mode; no promise until physical MIUI test. Synthetic browser tests verify no-route UI, cancel, return and real supplied file (not hardware).
- Debug package .trial2594 / STUDIO 94 isolated; release identity untouched.
