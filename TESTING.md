# OpenReader acceptance checklist

Use a locally saved, DRM-free book that contains selectable text. An EPUB with
two chapters and a three-page PDF are useful for testing.

## Core reader

- [ ] Add PDF, EPUB and TXT. Verify books are listed and can be reopened.
- [ ] PDF canvas shows the original page; jump to page 2, swipe left/right.
- [ ] EPUB chapter list jumps to the correct chapter; text is readable.
- [ ] Dark, light and system themes apply; no fixed reading header/footer.
- [ ] Floating controls hide after five seconds and reappear on tapping.
- [ ] Close the app and reopen; reading position is retained.

## Mandatory Android acceptance gate

- [ ] Install Google English and Malayalam offline voice data in Android settings.
- [ ] Enable Only offline voices and select an installed voice.
- [ ] Switch to airplane mode, disable Wi-Fi, tap Test voice. English works.
- [ ] Test Malayalam against a book with selectable Malayalam text, if downloaded.
- [ ] Start narration from a middle page in a PDF. Wait until audible.
- [ ] Lock the screen for at least 30–60 minutes, including page boundaries.
      Confirm uninterrupted continuous reading without needing to reopen.
- [ ] Check notification / lock-screen play, pause, resume, next and previous.
- [ ] Test Bluetooth play/pause, disconnection and reconnection.
- [ ] Test interruption by a call; confirm audio focus behavior and desired resume.
- [ ] Use a five-minute sleep timer; verify audio stops/pauses on schedule.
- [ ] Unlock and reopen the book; displayed page follows native progress.
- [ ] Stop, restart, switch books; only one audio session plays.
- [ ] Repeat with phone battery optimization enabled. If Samsung kills the service,
      test Settings → Apps → OpenReader → Battery → Unrestricted. Report the
      setting and Android version. Do not disable security features.

## PDF narration filtering

Set a top and bottom exclusion (e.g. 8%); stop and start again. Confirm repeated
header/footer text is not spoken. The original page should remain visually intact.
If the PDF has no text layer, OpenReader should report that OCR is required.

## PWA

- [ ] Open the deployed site once online and wait for service worker installation.
- [ ] Import a book, close/reload after setting airplane mode; reader still works.
- [ ] Voice test depends on browser-provided locally available voices.
- [ ] Do not require screen-off reading in PWA; use the Android APK.

## Failure report template

Phone / Android version:
App version / GitHub commit:
Voice name and language:
Airplane mode and battery setting:
Book type and page:
What happened / steps to reproduce:
Screenshot or Actions build log (omit private book text):

## Automated browser smoke test (optional)

The `tests/fixtures` folder contains original minimal test PDF, EPUB and TXT files.
Run `npm run build`, then install Python Playwright and its Chromium browser:

```sh
python -m pip install playwright
python -m playwright install chromium
python tests/browser-smoke.py
```

Use the `CHROMIUM_PATH` environment variable to select a compatible Chromium
binary. This checks the web reader and local storage using **mock speech
synthesis**; it does not test actual voice output or Android background playback.
