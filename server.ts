import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import helmet from 'helmet';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  runGeminiOcr,
  runGeminiTranscribe,
  runGeminiTts,
  type OcrStructuredBlock,
} from './server/ai/gemini.ts';
import { getProviderAdapter, listProviderAdapters } from './server/ai/registry.ts';
import type { ChatAttachmentInput, ChatTurnInput, ProviderId } from './server/ai/types.ts';
import { isValidSafeId, requireAuth, type AuthedRequest } from './server/auth.ts';
import {
  MAX_BATCH_FILES,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_MB,
  ensureDataDirs,
  resolveSafePath,
  sanitizeFileName,
  validateFileExtension,
} from './server/config.ts';
import {
  getUserProviderSecret,
  listUserProviderMeta,
  purgeUserSecrets,
  removeUserProviderKey,
  setUserProviderKey,
} from './server/crypto.ts';
import {
  buildDocxBuffer,
  buildHtmlString,
  buildPdfBuffer,
  buildPptxBuffer,
  buildTxtString,
  buildXlsxBuffer,
  buildZipBuffer,
  extractReadableText,
  markdownToBlocks,
} from './server/docEngine.ts';
import { enqueueJob, listBatchJobs } from './server/queue.ts';
import {
  deleteUserFile,
  getUserFile,
  listUserFiles,
  purgeAllUserFiles,
  renameUserFile,
  saveUserFile,
} from './server/storage.ts';

ensureDataDirs();

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);

app.use(express.json({ limit: '12mb' }));

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a minute and retry.' },
});

app.use('/api/', apiLimiter);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: MAX_BATCH_FILES,
  },
});

// ---- Public System Info ----
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    limits: {
      maxBatchFiles: MAX_BATCH_FILES,
      maxUploadMb: MAX_UPLOAD_MB,
    },
  });
});

// ---- Provider Registry & Encrypted Key Management ----
app.get('/api/providers', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.user!.uid;
  const savedMeta = listUserProviderMeta(uid);
  const providers = listProviderAdapters().map((adapter) => {
    const meta = savedMeta[adapter.id];
    const hasEnvKey =
      adapter.id === 'gemini'
        ? Boolean(process.env.GEMINI_API_KEY)
        : adapter.id === 'openai'
          ? Boolean(process.env.OPENAI_API_KEY)
          : adapter.id === 'anthropic'
            ? Boolean(process.env.ANTHROPIC_API_KEY)
            : adapter.id === 'deepseek'
              ? Boolean(process.env.DEEPSEEK_API_KEY)
              : Boolean(process.env.QWEN_API_KEY);

    return {
      id: adapter.id,
      name: adapter.name,
      managedByServer: adapter.managedByServer,
      defaultModel: adapter.defaultModel,
      defaultBaseUrl: adapter.defaultBaseUrl || '',
      models: adapter.models,
      capabilities: adapter.capabilities,
      configured: adapter.managedByServer ? hasEnvKey : Boolean(meta?.configured || hasEnvKey),
      keySource: adapter.managedByServer
        ? 'server_runtime'
        : meta?.configured
          ? 'user_encrypted'
          : hasEnvKey
            ? 'server_env'
            : 'none',
      keyHint: meta?.hint || '',
      baseUrl: meta?.baseUrl || adapter.defaultBaseUrl || '',
      selectedModel: meta?.selectedModel || adapter.defaultModel,
      enabled: adapter.managedByServer ? hasEnvKey : Boolean(meta?.enabled ?? hasEnvKey),
      updatedAt: meta?.updatedAt || null,
    };
  });

  res.json({ providers });
});

app.put('/api/providers/:providerId/config', requireAuth, (req: AuthedRequest, res) => {
  const { providerId } = req.params;
  if (providerId === 'gemini') {
    res.status(400).json({ error: 'Google Gemini is managed automatically by the server runtime.' });
    return;
  }
  const adapter = getProviderAdapter(providerId);
  if (!adapter) {
    res.status(404).json({ error: 'Unknown AI provider.' });
    return;
  }
  const { apiKey, baseUrl, selectedModel, enabled } = (req.body || {}) as {
    apiKey?: string;
    baseUrl?: string;
    selectedModel?: string;
    enabled?: boolean;
  };
  if (baseUrl && !/^https:\/\//i.test(baseUrl)) {
    res.status(400).json({ error: 'Base URL must start with https://' });
    return;
  }
  const rec = setUserProviderKey(req.user!.uid, providerId, apiKey, {
    baseUrl: baseUrl ? String(baseUrl).slice(0, 240) : undefined,
    selectedModel: selectedModel ? String(selectedModel).slice(0, 100) : undefined,
    enabled: typeof enabled === 'boolean' ? enabled : undefined,
  });

  res.json({
    ok: true,
    providerId,
    configured: Boolean(rec.ciphertext),
    keyHint: rec.hint,
    enabled: rec.enabled,
    selectedModel: rec.selectedModel || adapter.defaultModel,
    baseUrl: rec.baseUrl || adapter.defaultBaseUrl || '',
  });
});

app.delete('/api/providers/:providerId/config', requireAuth, (req: AuthedRequest, res) => {
  const { providerId } = req.params;
  if (providerId === 'gemini') {
    res.status(400).json({ error: 'Cannot remove server-managed Google Gemini provider.' });
    return;
  }
  removeUserProviderKey(req.user!.uid, providerId);
  res.json({ ok: true });
});

app.post('/api/providers/:providerId/test', requireAuth, async (req: AuthedRequest, res) => {
  const { providerId } = req.params;
  const adapter = getProviderAdapter(providerId);
  if (!adapter) {
    res.status(404).json({ error: 'Unknown AI provider.' });
    return;
  }
  const body = (req.body || {}) as { model?: string; baseUrl?: string; apiKey?: string };
  const secret = providerId === 'gemini' ? null : getUserProviderSecret(req.user!.uid, providerId);
  const result = await adapter.testConnection({
    apiKey: body.apiKey || secret?.apiKey || null,
    baseUrl: body.baseUrl || secret?.baseUrl,
    model: body.model || secret?.selectedModel,
  });
  res.json(result);
});

// ---- Multi-Model AI Chat ----
app.post('/api/chat', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const uid = req.user!.uid;
    const body = (req.body || {}) as {
      provider?: ProviderId;
      model?: string;
      prompt?: string;
      systemInstruction?: string;
      history?: ChatTurnInput[];
      attachmentFileIds?: string[];
      enableSearchGrounding?: boolean;
      language?: 'en' | 'ar' | 'mixed';
    };

    const providerId = body.provider || 'gemini';
    const adapter = getProviderAdapter(providerId);
    if (!adapter) {
      res.status(400).json({ error: `Unsupported AI provider: ${providerId}` });
      return;
    }

    const prompt = String(body.prompt || '').trim();
    if (!prompt) {
      res.status(400).json({ error: 'Prompt message cannot be empty.' });
      return;
    }

    const attachments: ChatAttachmentInput[] = [];
    const fileIds = Array.isArray(body.attachmentFileIds) ? body.attachmentFileIds.slice(0, MAX_BATCH_FILES) : [];

    for (const fileId of fileIds) {
      if (!isValidSafeId(fileId)) continue;
      const found = getUserFile(uid, fileId);
      if (!found) continue;
      const extractedText = await extractReadableText(
        found.buffer,
        found.record.mimeType,
        found.record.name
      );
      attachments.push({
        name: found.record.name,
        mimeType: found.record.mimeType,
        category: found.record.category,
        extractedText: extractedText || undefined,
        dataBase64:
          !extractedText && found.buffer.length <= 14 * 1024 * 1024
            ? found.buffer.toString('base64')
            : undefined,
      });
    }

    const secret = providerId === 'gemini' ? null : getUserProviderSecret(uid, providerId);
    const model = body.model || secret?.selectedModel || adapter.defaultModel;

    const bilingualInstruction =
      body.language === 'ar'
        ? 'Respond clearly in natural Arabic unless the user explicitly asks for another language. Preserve structured tables and headings cleanly in Markdown.'
        : 'Respond clearly and concisely in the user’s language (Arabic or English). Preserve structured tables and headings cleanly in Markdown.';

    const response = await adapter.chat({
      model,
      systemInstruction: body.systemInstruction
        ? `${bilingualInstruction}\n${body.systemInstruction}`
        : `You are Bayan Studio, a precise bilingual (Arabic/English) AI assistant for documents, research, spreadsheets, presentations, and structured analysis. ${bilingualInstruction}`,
      history: Array.isArray(body.history) ? body.history.slice(-20) : [],
      prompt,
      attachments,
      enableSearchGrounding: Boolean(body.enableSearchGrounding),
      language: body.language,
      apiKey: secret?.apiKey || null,
      baseUrl: secret?.baseUrl,
    });

    res.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI request failed.';
    res.status(500).json({ error: message });
  }
});

// ---- Multi-File Upload & Batch Queue (up to 30 files) ----
app.post('/api/files/upload', requireAuth, upload.array('files', MAX_BATCH_FILES), async (req: AuthedRequest, res) => {
  const uid = req.user!.uid;
  const files = (req.files || []) as Express.Multer.File[];
  if (files.length === 0) {
    res.status(400).json({ error: 'No files received.' });
    return;
  }

  const batchId = `batch_${crypto.randomBytes(6).toString('hex')}`;
  const operation = String(req.body?.operation || 'index');
  const accepted: Array<Record<string, unknown>> = [];
  const rejected: Array<{ name: string; reason: string }> = [];
  const jobs: Array<Record<string, unknown>> = [];

  for (const file of files) {
    const validation = validateFileExtension(file.originalname);
    if (!validation.valid || !validation.category || !validation.mime) {
      rejected.push({
        name: file.originalname,
        reason: `Unsupported file type (${validation.ext || 'unknown'}).`,
      });
      continue;
    }

    const saved = saveUserFile({
      ownerId: uid,
      name: file.originalname,
      buffer: file.buffer,
      mimeType: file.mimetype || validation.mime,
      category: validation.category,
      origin: 'upload',
      format: validation.ext.replace('.', '').toUpperCase(),
      batchId,
    });

    const job = enqueueJob({
      ownerId: uid,
      batchId,
      fileName: saved.name,
      operation,
      execute: async () => {
        if (operation === 'transcribe' && saved.category === 'audio') {
          const text = await runGeminiTranscribe({
            base64: file.buffer.toString('base64'),
            mimeType: saved.mimeType,
          });
          const out = saveUserFile({
            ownerId: uid,
            name: `${path.parse(saved.name).name}_transcript.txt`,
            buffer: Buffer.from(text, 'utf8'),
            mimeType: 'text/plain',
            category: 'export',
            origin: 'generated',
            format: 'TXT',
            batchId,
          });
          return { outputFileId: out.id, summary: text.slice(0, 200) };
        }
        const extracted = await extractReadableText(file.buffer, saved.mimeType, saved.name);
        return {
          summary: extracted ? `Indexed ${extracted.length} characters` : `Stored ${saved.category} (${saved.sizeBytes} bytes)`,
        };
      },
    });

    accepted.push({
      ...saved,
      downloadUrl: `/api/files/${saved.id}/download`,
    });
    jobs.push(job as unknown as Record<string, unknown>);
  }

  res.json({ batchId, accepted, rejected, jobs });
});

app.get('/api/files', requireAuth, (req: AuthedRequest, res) => {
  const files = listUserFiles(req.user!.uid).map((f) => ({
    ...f,
    downloadUrl: `/api/files/${f.id}/download`,
  }));
  res.json({ files });
});

app.get('/api/jobs', requireAuth, (req: AuthedRequest, res) => {
  const batchId = typeof req.query.batchId === 'string' ? req.query.batchId : undefined;
  res.json({ jobs: listBatchJobs(req.user!.uid, batchId) });
});

app.get('/api/files/:fileId/download', requireAuth, (req: AuthedRequest, res) => {
  const { fileId } = req.params;
  if (!isValidSafeId(fileId)) {
    res.status(400).json({ error: 'Invalid file ID.' });
    return;
  }
  const found = getUserFile(req.user!.uid, fileId);
  if (!found) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  res.setHeader('Content-Type', found.record.mimeType || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename*=UTF-8''${encodeURIComponent(sanitizeFileName(found.record.name))}`
  );
  res.send(found.buffer);
});

app.patch('/api/files/:fileId', requireAuth, (req: AuthedRequest, res) => {
  const { fileId } = req.params;
  const newName = String(req.body?.name || '').trim();
  if (!isValidSafeId(fileId) || !newName) {
    res.status(400).json({ error: 'Valid file ID and new name are required.' });
    return;
  }
  const updated = renameUserFile(req.user!.uid, fileId, newName);
  if (!updated) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  res.json({ file: { ...updated, downloadUrl: `/api/files/${updated.id}/download` } });
});

app.delete('/api/files/:fileId', requireAuth, (req: AuthedRequest, res) => {
  const { fileId } = req.params;
  if (!isValidSafeId(fileId)) {
    res.status(400).json({ error: 'Invalid file ID.' });
    return;
  }
  const ok = deleteUserFile(req.user!.uid, fileId);
  if (!ok) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/files/bundle-zip', requireAuth, async (req: AuthedRequest, res) => {
  const uid = req.user!.uid;
  const fileIds = Array.isArray(req.body?.fileIds) ? req.body.fileIds.slice(0, 30) : [];
  const entries: Array<{ name: string; data: Buffer }> = [];
  for (const id of fileIds) {
    if (!isValidSafeId(id)) continue;
    const found = getUserFile(uid, id);
    if (found) entries.push({ name: found.record.name, data: found.buffer });
  }
  if (entries.length === 0) {
    res.status(400).json({ error: 'Select at least one valid file to compress.' });
    return;
  }
  const zipBuf = await buildZipBuffer(entries);
  const saved = saveUserFile({
    ownerId: uid,
    name: `bayan_bundle_${Date.now()}.zip`,
    buffer: zipBuf,
    mimeType: 'application/zip',
    category: 'archive',
    origin: 'generated',
    format: 'ZIP',
  });
  res.json({ file: { ...saved, downloadUrl: `/api/files/${saved.id}/download` } });
});

// ---- Convert AI Output / Documents to DOCX, XLSX, PPTX, PDF, HTML, TXT ----
app.post('/api/documents/export', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const uid = req.user!.uid;
    const body = (req.body || {}) as {
      title?: string;
      format?: 'docx' | 'xlsx' | 'pptx' | 'pdf' | 'html' | 'txt';
      direction?: 'rtl' | 'ltr';
      detectedLanguage?: 'ar' | 'en' | 'mixed';
      blocks?: OcrStructuredBlock[];
      markdown?: string;
      origin?: 'generated' | 'ocr_export';
    };

    const title = sanitizeFileName(String(body.title || 'Bayan Document')).replace(/\.[^.]+$/, '');
    const format = body.format || 'docx';
    const blocks: OcrStructuredBlock[] =
      Array.isArray(body.blocks) && body.blocks.length > 0
        ? body.blocks
        : markdownToBlocks(title, String(body.markdown || ''));
    const direction =
      body.direction || (blocks.some((b) => b.direction === 'rtl') ? 'rtl' : 'ltr');
    const detectedLanguage =
      body.detectedLanguage || (direction === 'rtl' ? 'ar' : 'en');

    const input = { title, direction, detectedLanguage, blocks };
    let buffer: Buffer;
    let mimeType: string;
    let ext: string;
    let note: string | undefined;

    if (format === 'docx') {
      buffer = await buildDocxBuffer(input);
      mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      ext = 'docx';
    } else if (format === 'xlsx') {
      buffer = buildXlsxBuffer(input);
      mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      ext = 'xlsx';
    } else if (format === 'pptx') {
      buffer = await buildPptxBuffer(input);
      mimeType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
      ext = 'pptx';
    } else if (format === 'pdf') {
      const pdfRes = buildPdfBuffer(input);
      buffer = pdfRes.buffer;
      note = pdfRes.note;
      mimeType = 'application/pdf';
      ext = 'pdf';
    } else if (format === 'html') {
      buffer = Buffer.from(buildHtmlString(input), 'utf8');
      mimeType = 'text/html; charset=utf-8';
      ext = 'html';
    } else {
      buffer = Buffer.from(buildTxtString(input), 'utf8');
      mimeType = 'text/plain; charset=utf-8';
      ext = 'txt';
    }

    const saved = saveUserFile({
      ownerId: uid,
      name: `${title}.${ext}`,
      buffer,
      mimeType,
      category: 'export',
      origin: body.origin === 'ocr_export' ? 'ocr_export' : 'generated',
      format: ext.toUpperCase(),
    });

    res.json({
      file: { ...saved, downloadUrl: `/api/files/${saved.id}/download` },
      note,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Export failed.' });
  }
});

// ---- Intelligent OCR Endpoint ----
app.post('/api/ocr/extract', requireAuth, upload.single('file'), async (req: AuthedRequest, res) => {
  try {
    const file = req.file;
    let base64 = '';
    let mimeType = '';
    let fileName = '';

    if (file) {
      base64 = file.buffer.toString('base64');
      mimeType = file.mimetype || 'image/jpeg';
      fileName = file.originalname;
    } else if (req.body?.sampleAsset) {
      const allowedSamples: Record<string, string> = {
        invoice: 'ocr_sample_invoice_1798323198618.jpg',
        report: 'ocr_sample_report_1798323199551.jpg',
      };
      const fileKey = allowedSamples[String(req.body.sampleAsset)];
      if (!fileKey) {
        res.status(400).json({ error: 'Invalid sample document identifier.' });
        return;
      }
      const sampleDir = path.resolve(process.cwd(), 'src/assets/images');
      const fullPath = resolveSafePath(sampleDir, fileKey);
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'Sample document asset not found.' });
        return;
      }
      base64 = fs.readFileSync(fullPath).toString('base64');
      mimeType = 'image/jpeg';
      fileName = fileKey;
    } else {
      res.status(400).json({ error: 'Upload an image/PDF or choose a sample document.' });
      return;
    }

    const hintLanguage = (req.body?.languageHint as 'auto' | 'ar' | 'en' | 'mixed') || 'auto';
    const result = await runGeminiOcr({ base64, mimeType, fileName, hintLanguage });

    res.json({
      ...result,
      sourceFileName: fileName,
      sourceMimeType: mimeType,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'OCR extraction failed.' });
  }
});

// ---- Audio Transcription & High-Quality Gemini TTS ----
app.post('/api/audio/transcribe', requireAuth, upload.single('file'), async (req: AuthedRequest, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Audio file is required.' });
      return;
    }
    const text = await runGeminiTranscribe({
      base64: req.file.buffer.toString('base64'),
      mimeType: req.file.mimetype || 'audio/mp3',
      language: typeof req.body?.language === 'string' ? req.body.language : 'auto',
    });
    const saved = saveUserFile({
      ownerId: req.user!.uid,
      name: `${path.parse(req.file.originalname).name}_transcript.txt`,
      buffer: Buffer.from(text, 'utf8'),
      mimeType: 'text/plain',
      category: 'export',
      origin: 'generated',
      format: 'TXT',
    });
    res.json({
      transcript: text,
      file: { ...saved, downloadUrl: `/api/files/${saved.id}/download` },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Transcription failed.' });
  }
});

app.post('/api/tts/speak', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const text = String(req.body?.text || '').trim();
    if (!text) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }
    const language = req.body?.language === 'ar' ? 'ar' : 'en';
    const voice = typeof req.body?.voice === 'string' ? req.body.voice : 'Kore';
    const audio = await runGeminiTts({ text, language, voice });
    res.json(audio);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Speech synthesis failed.' });
  }
});

// ---- Deliverables: Real Android Kotlin Project & Docs ZIP Download ----
app.get('/api/deliverables/android-source', requireAuth, async (_req, res) => {
  try {
    const entries: Array<{ name: string; data: Buffer }> = [];
    const collectDir = (absDir: string, prefix: string) => {
      if (!fs.existsSync(absDir)) return;
      for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
        const full = resolveSafePath(absDir, entry.name);
        if (entry.isDirectory()) {
          collectDir(full, `${prefix}${entry.name}/`);
        } else {
          entries.push({ name: `${prefix}${entry.name}`, data: fs.readFileSync(full) });
        }
      }
    };
    collectDir(path.resolve(process.cwd(), 'android'), 'android/');
    collectDir(path.resolve(process.cwd(), 'docs'), 'docs/');

    if (entries.length === 0) {
      res.status(404).json({ error: 'Android source package not found.' });
      return;
    }
    const zipBuf = await buildZipBuffer(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="bayan-studio-android-and-docs.zip"');
    res.send(zipBuf);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to package Android deliverables.' });
  }
});

// ---- User Data Purge (GDPR / Play Data Deletion Compliance) ----
app.delete('/api/account/data', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.user!.uid;
  const filesRemoved = purgeAllUserFiles(uid);
  purgeUserSecrets(uid);
  res.json({ ok: true, filesRemoved });
});

// ---- Frontend Serving (Vite dev middleware vs static dist) ----
async function startServer() {
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bayan Studio server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
