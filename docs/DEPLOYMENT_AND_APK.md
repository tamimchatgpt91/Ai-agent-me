# Deployment & Android APK Guide

## Web / Backend Deployment
1. Set runtime environment variables from `.env.example` (`GEMINI_API_KEY`, optional `CONFIG_ENCRYPTION_KEY`, `MAX_UPLOAD_MB`, `MAX_BATCH_FILES`).
2. Install dependencies: `npm ci`
3. Build frontend: `npm run build`
4. Start server: `npm start` (binds to `0.0.0.0:3000` or `$PORT`).

## Building the Android APK

The Android project currently provides a native shell and file-sharing/upload prototype; it is not yet a native implementation of all web features. A fully working app also needs a deployed HTTPS backend and an Android Firebase app configuration.

### Test APK

The GitHub Actions workflow builds a debug APK when Android files change or when manually started from **Actions → Build Android APK → Run workflow**. Set the repository Actions secret `API_BASE_URL` to the deployed server origin (for example, `https://api.example.com`, without `/api`). Download the `bayan-studio-debug-apk` artifact from the completed workflow run. Debug APKs are for testing, not store distribution.

To build locally, install Android Studio with Android SDK 35, JDK 17, and Gradle 8.9, then run:
```bash
cd android
gradle assembleDebug -PAPI_BASE_URL=https://api.example.com
```

### Production APK

1. Register an Android app in the Firebase project using package name `com.bayanstudio.app`, download its `google-services.json`, and place it at `android/app/google-services.json`. Do not commit this file.
2. Configure an HTTPS `API_BASE_URL` and test the backend at `/api/health`.
3. Create a release keystore and keep it private. Copy `android/signing.properties.example` to `android/signing.properties` and enter the local keystore path and credentials. Never commit either file or the keystore.
4. Build a signed universal release APK:
   ```bash
   cd android
   gradle assembleRelease -PAPI_BASE_URL=https://api.example.com
   ```
5. Verify and test `android/app/build/outputs/apk/release/app-universal-release.apk` before submitting it to Bab Sharqi.

The current Kotlin app is only a shell; generating an APK from it does not yet provide feature parity with the web app. Native login and the chat, OCR, provider, file-workspace, and settings flows still need to be implemented and tested before calling the APK complete.
