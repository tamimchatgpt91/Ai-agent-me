# Google Play Preparation & Data Safety Disclosure

> **Important Status Notice:** These materials are **prepared for Google Play submission and review**. This application is **not** officially Google Play certified, approved, or licensed until your signed release completes Google Play Console review.

## Technical Alignment
- `minSdk = 31` (Android 12+), `targetSdk = 35`
- HTTPS enforced (`usesCleartextTraffic="false"`)
- Backup disabled (`allowBackup="false"`) to avoid accidental credential extraction
- Minimal permissions: `INTERNET`, `POST_NOTIFICATIONS` (optional task completion alerts)
- Account & data deletion workflow included in Settings (`DELETE /api/account/data`)

## Data Safety Summary
| Data Type | Collected | Purpose | Encrypted in Transit | User Deletion |
| --- | --- | --- | --- | --- |
| Account email & display name | Yes (Firebase Auth) | Authentication & cross-device sync | Yes (TLS) | Yes |
| User prompts & uploaded files | Yes | Requested AI/OCR processing & cloud workspace | Yes (TLS) | Yes |
| Third-party API keys (optional BYOK) | Optional | Proxying user-selected AI providers | Yes (TLS + AES-256-GCM at rest) | Yes |
| Device slot metadata (Web / 2 Android) | Yes | Cross-device sync display | Yes (TLS) | Yes |
