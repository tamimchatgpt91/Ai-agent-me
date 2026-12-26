# Bayan Studio — System Architecture

## Overview
Bayan Studio is a bilingual (Arabic RTL / English LTR), cloud-connected platform combining:
1. **Multi-Model AI Assistant** (`server/ai/*`): Pluggable `AIProviderAdapter` interface supporting Google Gemini (Interactions API + Search Grounding + Audio/Video/PDF), OpenAI (ChatGPT), Anthropic Claude, DeepSeek, and Alibaba Qwen (DashScope OpenAI-compatible).
2. **Batch File Processing & Document Engine** (`server/docEngine.ts`, `server/queue.ts`): Concurrency-limited queue (max 3 workers, batches up to 30 mixed files, automatic retries) and real exporters for DOCX, XLSX, PPTX, PDF, HTML, TXT, and ZIP.
3. **Intelligent OCR & Interactive Editor** (`src/components/OcrView.tsx`): Bilingual RTL/LTR extraction producing structured editable blocks/tables, Undo/Redo stack, auto-save, side-by-side original comparison, word-level TTS (Browser Web Speech + Gemini Neural WAV), and faithful multi-format reconstruction.
4. **Cloud Synchronization** (Firebase Auth + Cloud Firestore): Shared Google account linking Web + up to two Android 12+ devices with real-time listeners and offline caching.
5. **Security & Key Management** (`server/crypto.ts`, `server/auth.ts`, `firestore.rules`): Cryptographic Firebase ID token verification on every Express API route, AES-256-GCM encryption for user-supplied third-party API keys, path-confined disk storage, MIME allowlist, rate limiting, and owner-only Firestore security rules.
