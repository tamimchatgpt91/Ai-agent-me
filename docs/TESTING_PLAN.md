# Bayan Studio — Testing & Verification Checklist

1. **Multi-Provider Switching**: Verify Gemini responds out of the box via server runtime; test OpenAI, Anthropic, DeepSeek, and Qwen BYOK configuration, connection test, capability warnings, and mid-conversation switching.
2. **30-File Batch Queue**: Upload 30 mixed files (PDF, DOCX, XLSX, PNG, TXT, MP3) in one batch and verify queue executes with concurrency cap (3), rejects unsupported extensions, and allows ZIP compression & download.
3. **Bilingual OCR & Editing**: Run OCR on both included sample documents (`invoice` mixed AR/EN and `report` English). Edit table cells, toggle RTL/LTR, test Undo/Redo, confirm auto-save persists across reload.
4. **Word-Level TTS**: Click individual Arabic and English words in the TTS strip, adjust playback rate, and test both System Voices and Gemini Neural WAV synthesis.
5. **Document Reconstruction Export**: Export edited OCR documents as DOCX, XLSX, PPTX, PDF, HTML, TXT, PNG, and JPG; verify Arabic shaping and table structure.
6. **Cross-Device Sync & Auth Security**: Sign in with the same Google account across Web and two Android devices; verify Firestore rules block unauthorized cross-user access and unauthenticated `/api/*` calls return HTTP 401.
