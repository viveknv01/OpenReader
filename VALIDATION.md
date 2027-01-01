# Validation performed
Date: 1 January 2027.

| Check | Result |
|---|---|
| npm production dependency audit (pinned lockfile) | 0 reported known vulnerabilities at check time |
| JavaScript unit tests | 3 passed (text chunking including Malayalam; PDF margin/page-number skipping; logical page sizes) |
| Vite production web build | Passed |
| Capacitor Android synchronization | Passed |
| Headless Chromium mobile-sized smoke test | Passed: PDF import/render and jump, mock narration and margin removal, EPUB TOC navigation, TXT import, theme switch, floating auto-hide and reveal, offline reload, preserved page |
| Native Java source compilation against Android 35 API, Capacitor 7.6.11 and Media3 1.5.1 class libraries | Passed separately using Eclipse Java compiler |
| Complete Gradle Android APK packaging | NOT verified in this environment (Gradle could not retrieve Android Gradle Plugin 8.7.2 from its Maven repositories: network unreachable). GitHub Actions workflow supplied. |
| Android screen lock, airplane mode, Bluetooth, TTS audio output on physical device | NOT tested. Required acceptance gate. |

The automated browser test replaces actual speech output with a mock to check
the selected text and control flow. A passing browser test does not verify voice
quality, availability, or lock-screen playback. The native source compile
checks Java types/classes; it is not the same as a successful Gradle APK build
or installation. The APK must be built and tested with the GitHub workflow.

Build warning: Vite reports a relatively large JavaScript bundle because the
reader includes PDF.js and EPUB.js locally for offline operation.
