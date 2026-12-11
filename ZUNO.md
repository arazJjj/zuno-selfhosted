# Zuno for Android (Fluxer edition)

This branch is **fluxerapp/flutter_client** (https://github.com/fluxerapp/flutter_client,
AGPL-3.0, canary commit ee607b9) rebranded as **Zuno**. All credit for the app goes to
Fluxer Platform AB and the Fluxer contributors. Fluxer artwork is CC BY-SA; Zuno replaces
the logos with its own mascot icon.

Changes (script: `zuno/rebrand_android.py`):
- default server `https://zunochat-app.onrender.com` (`lib/core/instance/instance_constants.dart`)
- user-visible "Fluxer" → "Zuno" in UI strings and translations (code identifiers, `X-Fluxer-*`
  headers and client-properties names kept)
- app id `chat.zuno.app2`, label "Zuno", launcher/notification/splash icons = Zuno mascot on #1AC6FF
- OSS build (UnifiedPush, no Firebase / Google Play services), signed with the throwaway key in
  `android/keystore/` (`android/key.properties`)
- upstream CI workflows removed; `.github/workflows/zuno-android.yml` builds the APK and
  publishes it as a GitHub prerelease.

Source for AGPL §13: this branch.

- device name "Zuno Android"; instance URL hint/placeholder point at zunochat-app.onrender.com; CI builds arm64-v8a only.

## Zuno Phoenix (branch `phoenix`)
Red edition (#D0422C) of this app: app id `chat.zuno.phoenix2`, label "Zuno Phoenix", device name "Zuno Phoenix Android", brand colour #D0422C in all Flutter themes, red splash and launcher icons from the red mascot, one-time "Welcome to Zuno Phoenix" screen (`lib/features/zuno/phoenix_welcome_gate.dart`). Script: `zuno/rebrand_phoenix.py`.
