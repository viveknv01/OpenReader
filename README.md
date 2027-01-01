# OpenReader — Phase 1 + Phase 2
An original, private, local-first book reader for Android and the web. No account,
advertisements, analytics, cloud TTS, server, or subscription is built in.

**For screen-locked listening, install the Android APK.** The PWA uses browser
speech synthesis and cannot promise that narration will continue while the screen
is locked. The Android implementation uses native Android TTS to synthesize WAV
segments and Media3 ExoPlayer in a media-playback foreground service. It does not
depend on JavaScript timers, a visible WebView, or Wi-Fi during playback once
voice data is installed. Actual behavior must be tested on your Samsung S23 Ultra.

## Build an Android APK without Android Studio

1. Extract this zip. Open the `OpenReader` folder. It contains `package.json`,
   `android/`, and the hidden `.github/` directory.
2. Create a GitHub repository (a private repo is fine within Actions free minutes).
3. Upload **the contents of the OpenReader folder** to the repository root. Do not
   upload the outer zip as a single file. Make sure `.github/workflows/build.yml`
   is present; GitHub's workflow detection depends on it. Upload with GitHub's web
   interface, GitHub Desktop or Git from VS Code.
4. Open the repository's **Actions** tab → **Build OpenReader** → **Run workflow**.
   A push to `main` or `master` also runs it. The runner installs Node, Java and
   Android SDK tools; nothing needs to be installed on your computer.
5. After the build succeeds, open its run, scroll to **Artifacts**, download
   **OpenReader-Android-APK**, unzip the artifact, and transfer `OpenReader.apk`
   to your phone. The separate **OpenReader-PWA** artifact is the web distribution.
6. Open the APK on your phone and approve installation from that trusted source.
   Keep Android security protection enabled. This debug APK is intended for
   personal sideloading, not Play Store production distribution.

### Updating without losing your library

A fresh GitHub runner normally creates a different debug signing key. Android
will reject a new APK with a different signing key as an update. Uninstalling
the old app removes imported books and their progress. Keep your original book
files as backups.

For repeatable installs, the workflow accepts an optional repository Actions
secret `OPENREADER_DEBUG_KEYSTORE_B64`: base64 of a **personal debug-format**
keystore (alias `androiddebugkey`, password `android` for store/key).
Create one before the first important build, using Java keytool in a trusted
environment or a private cloud runner, and keep the original privately backed up.
Never commit a keystore or share its contents. Once set, subsequent builds use
the same key. A production release needs proper release signing and review.

Example keytool command, on a machine/runner that already has a JDK:
```sh
keytool -genkeypair -v -keystore debug.keystore -storetype JKS \
  -storepass android -alias androiddebugkey -keypass android \
  -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=OpenReader Personal"
```
Encode locally in PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("debug.keystore"))`.
Set the resulting value in GitHub Settings → Secrets and variables → Actions →
New repository secret. The debug password is conventional, so the keystore file
itself must remain private.

## On your Samsung phone

1. Search Android Settings for **Text-to-speech output**. Choose Google as the
   preferred TTS engine, and use its settings to install English (India),
   Malayalam (India) and any other available voice data.
2. Open OpenReader, tap the settings gear, choose **Only offline voices**, select
   a language and voice, then use **Test voice**.
3. Add a text-based PDF, EPUB or TXT with **Add book**.
4. Tap the page to show floating controls. Use the page number to jump directly,
   the arrows or horizontal swipe to move pages, and the chapter icon for TOC.
   Tap Play and wait for preparation. The reader extracts the remaining pages
   into a local queue; on big PDFs this may take time. Tap Stop to cancel.
5. Once narration begins, lock the screen. Media notification controls and
   Bluetooth media buttons are managed by the native MediaSession.
6. Use the voice settings to set speed, pitch, sleep timer and PDF top/bottom
   exclusion percentages. Narration settings take effect on the next start.
   Stop and start to apply changes. Settings are saved locally.
7. Tap a page to hide controls; they also auto-hide after five seconds of pointer
   inactivity. Tap the floating ellipsis or the page again to reveal them.

## PWA / desktop

Run `npm ci`, `npm run dev` if Node 22 is available. For deployment run
`npm run build` and upload only `dist/` to HTTPS static hosting. No server API.
For GitHub Pages, enable Settings → Pages → Source: GitHub Actions, then run
**Optional PWA deployment** from the Actions tab. Open the deployed page once
online to cache the app and install it using your browser's Install / Add to
Home Screen function. The APK includes the same bundled web assets directly. A separate ready-to-host PWA zip can be extracted and uploaded without a local Node setup.

Imported files live in IndexedDB (Dexie). The PWA service worker precaches
application code, PDF worker, font and CMap assets. It does not fetch or upload
books to a server. Browser storage can be cleared or evicted by the OS. Retain
original books. The Android APK and standalone PWA have separate local libraries.

## Implementation notes

- PDF.js draws the original PDF page to canvas and extracts text for narration.
  The PDF margin and page-number exclusions affect only voice reading.
- EPUB.js opens DRM-free EPUBs and builds logical text pages from spine
  sections/TOC. This version is deliberately text-first: EPUB illustrations,
  original layout, precise internal anchor locations, and DRM are not supported.
  Chapters map to the start of the section. TXT similarly uses logical pages.
- PDF text order follows the source's extraction order. Multi-column PDFs,
  tables, unusual scripts and ligatures can require correction. OCR of scanned
  PDFs is not implemented. Encrypted/password-protected files are not supported.
- JavaScript splits readable text into bounded segments and passes a queue to
  a private Android file. The Android service reads the queue, synthesizes with
  Android TTS, prefetches up to three segments ahead, and plays WAVs using Media3.
  Old audio is discarded as the queue progresses; private audio cache is
  cleaned when the service stops. This is not an audiobook export tool.
- Native progress (page/segment) is stored in SharedPreferences and synchronized
  with Dexie when the WebView is active again. Pause/resume uses the actual
  audio position in the active service. After a full stop/process death,
  narration restarts at the saved segment rather than exact word/timestamp.
- Native voice selection tries Google installed on the device, with Android's
  fallback behavior if unavailable. Voices reported missing or network-dependent
  are excluded from offline-only mode. Quality and actual language support
  depend on installed voice data. There is no Google Cloud API key. Selecting a network voice may send text to the device voice provider; leave Only offline voices enabled for local narration.
- The PWA uses Web Speech API, which might depend on network or stop when
  backgrounded. If no offline voice is exposed by the browser, use the APK.
- APK uses an Android mediaPlayback foreground service and a partial wake lock
  during synthesis. It stops on explicit Stop, sleep pauses, or natural completion.
  Force stop, OS process termination, reboot, unavailable voices, and some
  manufacturer power policies can interrupt playback. This is normal Android
  behavior, not a promise of uninterrupted execution indefinitely.
- Android minimum version: 8.0 (API 26); target Android 15 (API 35).
- No source book is supplied; import a file you have access to.

## Local build (optional for developers)

```sh
npm ci
npm test
npm run android:sync
cd android
./gradlew :app:assembleDebug
```

Requires Java 21 and Android SDK 35 locally only if you choose to build this way.
GitHub Actions is the intended build route.

## Physical-device acceptance test (required)

See `TESTING.md`. Screen-locked offline reading is the acceptance gate for next
development. Do not treat the existence of a foreground service as proof that
the feature has passed on your device.
