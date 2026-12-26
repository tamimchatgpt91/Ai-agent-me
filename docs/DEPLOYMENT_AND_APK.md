# Deployment & Universal Signed Android APK Guide

## Web / Backend Deployment
1. Set runtime environment variables from `.env.example` (`GEMINI_API_KEY`, optional `CONFIG_ENCRYPTION_KEY`, `MAX_UPLOAD_MB`, `MAX_BATCH_FILES`).
2. Install dependencies: `npm install`
3. Build frontend: `npm run build`
4. Start server: `npm start` (binds to `0.0.0.0:3000` or `$PORT`).

## Building the Universal Signed Android APK (Android 12+)
Note: This hosted web build environment does not bundle the Android SDK/JDK/keystore, so you build and sign the universal APK cleanly in Android Studio or CI using the included `/android/` Gradle project:
1. Copy `android/signing.properties.example` to `android/signing.properties` and supply your release keystore path/passwords.
2. Add your `google-services.json` from Firebase Console into `android/app/`.
3. Update `API_BASE_URL` in `android/app/build.gradle.kts` to your deployed HTTPS server URL.
4. Run:
   ```bash
   cd android
   ./gradlew assembleRelease
   ```
5. Collect the single installable universal APK at:
   `android/app/build/outputs/apk/release/app-universal-release.apk`
