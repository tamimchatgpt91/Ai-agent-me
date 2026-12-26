import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Columns,
  Download,
  Heading2,
  Italic,
  Loader2,
  Pause,
  Play,
  Plus,
  Redo2,
  Square,
  Table2,
  Trash2,
  Undo2,
  Upload,
  Volume2,
  AlertCircle,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  apiFetch,
  downloadAuthenticatedFile,
  type OcrBlock,
  type ServerFileRecord,
} from '../lib/api';
import { detectDirection, TRANSLATIONS, type Lang } from '../lib/i18n';
import type { User } from 'firebase/auth';

interface OcrDocMeta {
  id: string;
  title: string;
  sourceFileName: string;
  sourceMimeType: string;
  detectedLanguage: 'ar' | 'en' | 'mixed';
  direction: 'rtl' | 'ltr';
  pageCount: number;
  plainText: string;
  fidelityNotes?: string;
  tableCount?: number;
  sampleAssetPath?: string;
}

const SAMPLE_ASSETS = {
  invoice: '/src/assets/images/ocr_sample_invoice_1798323198618.jpg',
  report: '/src/assets/images/ocr_sample_report_1798323199551.jpg',
};

interface OcrViewProps {
  lang: Lang;
  user: User;
  activeDocId: string | null;
  onSelectDoc: (id: string | null) => void;
}

export const OcrView: React.FC<OcrViewProps> = ({ lang, user, activeDocId, onSelectDoc }) => {
  const t = TRANSLATIONS[lang];
  const [docs, setDocs] = useState<OcrDocMeta[]>([]);
  const [blocks, setBlocks] = useState<OcrBlock[]>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<OcrBlock[][]>([]);
  const [redoStack, setRedoStack] = useState<OcrBlock[][]>([]);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showOriginal, setShowOriginal] = useState(true);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [languageHint, setLanguageHint] = useState<'auto' | 'ar' | 'en' | 'mixed'>('auto');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);

  // TTS state
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>('');
  const [ttsEngine, setTtsEngine] = useState<'browser' | 'gemini'>('browser');
  const [geminiVoice, setGeminiVoice] = useState<string>('Kore');
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [speakingWord, setSpeakingWord] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const activeDoc = useMemo(() => docs.find((d) => d.id === activeDocId) || null, [docs, activeDocId]);

  // Load browser speech voices
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      setVoices(list);
      if (list.length > 0 && !selectedVoiceURI) {
        const preferred =
          list.find((v) => v.lang.startsWith(lang === 'ar' ? 'ar' : 'en')) || list[0];
        if (preferred) setSelectedVoiceURI(preferred.voiceURI);
      }
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.cancel();
    };
  }, [lang, selectedVoiceURI]);

  // Sync user's OCR documents list
  useEffect(() => {
    const q = query(
      collection(db, 'ocrDocuments'),
      where('ownerId', '==', user.uid),
      orderBy('updatedAt', 'desc'),
      limit(30)
    );
    return onSnapshot(
      q,
      (snap) => {
        const items: OcrDocMeta[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || 'Untitled'),
            sourceFileName: String(data.sourceFileName || ''),
            sourceMimeType: String(data.sourceMimeType || ''),
            detectedLanguage:
              data.detectedLanguage === 'ar' || data.detectedLanguage === 'mixed'
                ? data.detectedLanguage
                : 'en',
            direction: data.direction === 'rtl' ? 'rtl' : 'ltr',
            pageCount: Number(data.pageCount || 1),
            plainText: String(data.plainText || ''),
            fidelityNotes: typeof data.fidelityNotes === 'string' ? data.fidelityNotes : undefined,
            tableCount: Number(data.tableCount || 0),
            sampleAssetPath: typeof data.sampleAssetPath === 'string' ? data.sampleAssetPath : undefined,
          };
        });
        setDocs(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'ocrDocuments')
    );
  }, [user.uid]);

  // Load blocks for selected document
  useEffect(() => {
    if (!activeDocId) {
      setBlocks([]);
      setSelectedBlockId(null);
      return;
    }
    const loadBlocks = async () => {
      try {
        const q = query(
          collection(db, 'ocrDocuments', activeDocId, 'blocks'),
          where('ownerId', '==', user.uid),
          orderBy('order', 'asc'),
          limit(100)
        );
        const snap = await getDocs(q);
        const loaded: OcrBlock[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            order: Number(data.order || 0),
            type: (data.type as OcrBlock['type']) || 'paragraph',
            level: Number(data.level || 2),
            direction: data.direction === 'rtl' ? 'rtl' : 'ltr',
            alignment: (data.alignment as OcrBlock['alignment']) || 'left',
            color: typeof data.color === 'string' ? data.color : '#0f172a',
            fontSize: Number(data.fontSize || 12),
            bold: Boolean(data.bold),
            italic: Boolean(data.italic),
            text: String(data.text || ''),
            rows: Array.isArray(data.rows) ? data.rows : undefined,
          };
        });
        setBlocks(loaded);
        setUndoStack([]);
        setRedoStack([]);
        setSelectedBlockId(loaded[0]?.id || null);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `ocrDocuments/${activeDocId}/blocks`);
      }
    };
    void loadBlocks();
  }, [activeDocId, user.uid]);

  useEffect(() => {
    if (activeDoc?.sampleAssetPath) {
      setPreviewUrl(activeDoc.sampleAssetPath);
    }
  }, [activeDoc?.sampleAssetPath]);

  const computePlainText = (list: OcrBlock[]) =>
    list
      .map((b) =>
        b.type === 'table' && b.rows?.length
          ? b.rows.map((r) => r.cells.join('\t')).join('\n')
          : b.text
      )
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 95000);

  // Debounced auto-save to Firestore
  const scheduleSave = useCallback(
    (docId: string, nextBlocks: OcrBlock[]) => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      setSaving(true);
      saveTimerRef.current = window.setTimeout(async () => {
        try {
          const batch = writeBatch(db);
          const tableCount = nextBlocks.filter((b) => b.type === 'table').length;
          batch.update(doc(db, 'ocrDocuments', docId), {
            plainText: computePlainText(nextBlocks),
            tableCount,
            updatedAt: serverTimestamp(),
          });
          for (const [idx, b] of nextBlocks.entries()) {
            batch.set(
              doc(db, 'ocrDocuments', docId, 'blocks', b.id),
              {
                ownerId: user.uid,
                docId,
                order: idx,
                type: b.type,
                level: b.level || 2,
                direction: b.direction,
                alignment: b.alignment,
                color: b.color || '#0f172a',
                fontSize: b.fontSize || 12,
                bold: Boolean(b.bold),
                italic: Boolean(b.italic),
                text: (b.text || '').slice(0, 24000),
                ...(b.rows ? { rows: b.rows.slice(0, 100) } : {}),
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );
          }
          await batch.commit();
        } catch (err) {
          console.error('OCR autosave error:', err);
        } finally {
          setSaving(false);
        }
      }, 1100);
    },
    [user.uid]
  );

  const commitBlocks = (next: OcrBlock[], pushUndo = true) => {
    if (pushUndo) {
      setUndoStack((prev) => [...prev.slice(-24), blocks]);
      setRedoStack([]);
    }
    setBlocks(next);
    if (activeDocId) scheduleSave(activeDocId, next);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, blocks]);
    setUndoStack((u) => u.slice(0, -1));
    setBlocks(prev);
    if (activeDocId) scheduleSave(activeDocId, prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, blocks]);
    setRedoStack((r) => r.slice(0, -1));
    setBlocks(next);
    if (activeDocId) scheduleSave(activeDocId, next);
  };

  const saveExtractedDocument = async (
    payload: {
      title: string;
      sourceFileName: string;
      sourceMimeType: string;
      detectedLanguage: 'ar' | 'en' | 'mixed';
      direction: 'rtl' | 'ltr';
      plainText: string;
      fidelityNotes: string;
      blocks: Array<Omit<OcrBlock, 'id'>>;
    },
    sampleAssetPath?: string
  ) => {
    const docRef = await addDoc(collection(db, 'ocrDocuments'), {
      ownerId: user.uid,
      title: payload.title.slice(0, 175),
      sourceFileName: payload.sourceFileName.slice(0, 230),
      sourceMimeType: payload.sourceMimeType.slice(0, 110),
      detectedLanguage: payload.detectedLanguage,
      direction: payload.direction,
      pageCount: 1,
      plainText: payload.plainText.slice(0, 95000),
      fidelityNotes: payload.fidelityNotes.slice(0, 1400),
      tableCount: payload.blocks.filter((b) => b.type === 'table').length,
      ...(sampleAssetPath ? { sampleAssetPath } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const createdBlocks: OcrBlock[] = [];
    for (const [idx, b] of payload.blocks.entries()) {
      const bId = `b_${idx}_${Math.random().toString(36).slice(2, 7)}`;
      await setDoc(doc(db, 'ocrDocuments', docRef.id, 'blocks', bId), {
        ownerId: user.uid,
        docId: docRef.id,
        order: idx,
        type: b.type,
        level: b.level || 2,
        direction: b.direction,
        alignment: b.alignment,
        color: b.color || '#0f172a',
        fontSize: b.fontSize || 12,
        bold: Boolean(b.bold),
        italic: Boolean(b.italic),
        text: (b.text || '').slice(0, 24000),
        ...(b.rows ? { rows: b.rows.slice(0, 100) } : {}),
        updatedAt: serverTimestamp(),
      });
      createdBlocks.push({ ...b, id: bId, order: idx });
    }
    setBlocks(createdBlocks);
    setSelectedBlockId(createdBlocks[0]?.id || null);
    onSelectDoc(docRef.id);
  };

  const runOcrFile = async (file: File) => {
    setErrorMsg(null);
    setExportNote(null);
    setExtracting(true);
    try {
      if (file.type.startsWith('image/')) {
        setPreviewUrl(URL.createObjectURL(file));
      } else {
        setPreviewUrl(null);
      }
      const formData = new FormData();
      formData.append('file', file);
      formData.append('languageHint', languageHint);
      const res = await apiFetch<{
        title: string;
        sourceFileName: string;
        sourceMimeType: string;
        detectedLanguage: 'ar' | 'en' | 'mixed';
        direction: 'rtl' | 'ltr';
        plainText: string;
        fidelityNotes: string;
        blocks: Array<Omit<OcrBlock, 'id'>>;
      }>('/api/ocr/extract', { method: 'POST', body: formData });
      await saveExtractedDocument(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'OCR extraction failed.');
    } finally {
      setExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const runOcrSample = async (sampleKey: 'invoice' | 'report') => {
    setErrorMsg(null);
    setExportNote(null);
    setExtracting(true);
    setPreviewUrl(SAMPLE_ASSETS[sampleKey]);
    try {
      const res = await apiFetch<{
        title: string;
        sourceFileName: string;
        sourceMimeType: string;
        detectedLanguage: 'ar' | 'en' | 'mixed';
        direction: 'rtl' | 'ltr';
        plainText: string;
        fidelityNotes: string;
        blocks: Array<Omit<OcrBlock, 'id'>>;
      }>('/api/ocr/extract', {
        method: 'POST',
        body: JSON.stringify({ sampleAsset: sampleKey, languageHint }),
      });
      await saveExtractedDocument(res, SAMPLE_ASSETS[sampleKey]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sample OCR failed.');
    } finally {
      setExtracting(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    try {
      await deleteDoc(doc(db, 'ocrDocuments', docId));
      if (activeDocId === docId) {
        onSelectDoc(null);
        setBlocks([]);
        setPreviewUrl(null);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `ocrDocuments/${docId}`);
    }
  };

  const updateBlock = (id: string, patch: Partial<OcrBlock>) => {
    commitBlocks(blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const updateTableCell = (blockId: string, rIdx: number, cIdx: number, val: string) => {
    commitBlocks(
      blocks.map((b) => {
        if (b.id !== blockId || !b.rows) return b;
        const rows = b.rows.map((r, ri) =>
          ri === rIdx ? { ...r, cells: r.cells.map((c, ci) => (ci === cIdx ? val : c)) } : r
        );
        return { ...b, rows };
      })
    );
  };

  const addBlock = (type: 'heading' | 'paragraph' | 'table') => {
    const isRtl = activeDoc?.direction === 'rtl' || lang === 'ar';
    const newBlock: OcrBlock = {
      id: `b_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      order: blocks.length,
      type,
      level: 2,
      direction: isRtl ? 'rtl' : 'ltr',
      alignment: isRtl ? 'right' : 'left',
      color: '#0f172a',
      fontSize: type === 'heading' ? 18 : 12,
      bold: type === 'heading',
      italic: false,
      text:
        type === 'heading'
          ? isRtl
            ? 'عنوان جديد'
            : 'New Heading'
          : type === 'table'
            ? isRtl
              ? 'جدول جديد'
              : 'New Table'
            : isRtl
              ? 'فقرة جديدة...'
              : 'New paragraph...',
      ...(type === 'table'
        ? {
            rows: [
              { isHeader: true, cells: isRtl ? ['العمود 1', 'العمود 2'] : ['Column 1', 'Column 2'] },
              { cells: ['', ''] },
            ],
          }
        : {}),
    };
    commitBlocks([...blocks, newBlock]);
    setSelectedBlockId(newBlock.id);
  };

  const removeBlock = async (id: string) => {
    const next = blocks.filter((b) => b.id !== id);
    commitBlocks(next);
    if (activeDocId) {
      await deleteDoc(doc(db, 'ocrDocuments', activeDocId, 'blocks', id)).catch(() => undefined);
    }
  };

  // Text-to-Speech (Browser Web Speech + Gemini Natural Neural WAV)
  const stopSpeaking = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsSpeaking(false);
    setIsPaused(false);
    setSpeakingWord(null);
  };

  const speakText = async (text: string, wordLabel?: string) => {
    const clean = text.trim();
    if (!clean) return;
    stopSpeaking();
    const detected = detectDirection(clean) === 'rtl' ? 'ar' : 'en';
    setSpeakingWord(wordLabel || null);
    setIsSpeaking(true);

    if (ttsEngine === 'gemini') {
      try {
        const res = await apiFetch<{ wavBase64: string; mimeType: string }>('/api/tts/speak', {
          method: 'POST',
          body: JSON.stringify({ text: clean, language: detected, voice: geminiVoice }),
        });
        const audio = new Audio(`data:${res.mimeType || 'audio/wav'};base64,${res.wavBase64}`);
        audio.playbackRate = speechRate;
        audioRef.current = audio;
        audio.onended = () => {
          setIsSpeaking(false);
          setSpeakingWord(null);
        };
        audio.onerror = () => {
          setIsSpeaking(false);
          setSpeakingWord(null);
        };
        await audio.play();
        return;
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Neural TTS failed; falling back to browser voice.');
        setIsSpeaking(false);
      }
    }

    if (!('speechSynthesis' in window)) {
      setErrorMsg('Browser speech synthesis is unavailable on this device.');
      setIsSpeaking(false);
      return;
    }

    const utt = new SpeechSynthesisUtterance(clean);
    utt.lang = detected === 'ar' ? 'ar-SA' : 'en-US';
    utt.rate = speechRate;
    const matchVoice =
      voices.find((v) => v.voiceURI === selectedVoiceURI && v.lang.toLowerCase().startsWith(detected)) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(detected));
    if (matchVoice) utt.voice = matchVoice;
    utt.onend = () => {
      setIsSpeaking(false);
      setIsPaused(false);
      setSpeakingWord(null);
    };
    utt.onerror = () => {
      setIsSpeaking(false);
      setIsPaused(false);
      setSpeakingWord(null);
    };
    window.speechSynthesis.speak(utt);
  };

  const togglePause = () => {
    if (ttsEngine === 'gemini' && audioRef.current) {
      if (audioRef.current.paused) {
        void audioRef.current.play();
        setIsPaused(false);
      } else {
        audioRef.current.pause();
        setIsPaused(true);
      }
      return;
    }
    if ('speechSynthesis' in window) {
      if (isPaused) {
        window.speechSynthesis.resume();
        setIsPaused(false);
      } else {
        window.speechSynthesis.pause();
        setIsPaused(true);
      }
    }
  };

  // Export DOCX, XLSX, PPTX, PDF, HTML, TXT or pixel-shaped PNG/JPG
  const handleExport = async (format: 'docx' | 'xlsx' | 'pptx' | 'pdf' | 'html' | 'txt' | 'png' | 'jpg') => {
    if (!activeDoc) return;
    setErrorMsg(null);
    setExportNote(null);
    setExportingFormat(format);
    try {
      if (format === 'png' || format === 'jpg') {
        const canvas = document.createElement('canvas');
        const width = 1240;
        const height = Math.max(1600, 260 + blocks.length * 140);
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable.');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.direction = activeDoc.direction;
        let y = 90;
        for (const b of blocks) {
          const isRtl = b.direction === 'rtl';
          const x = isRtl ? width - 80 : 80;
          ctx.textAlign = isRtl ? 'right' : 'left';
          ctx.fillStyle = b.color || '#0f172a';
          const fontSize = (b.fontSize || 14) * 1.9;
          ctx.font = `${b.bold || b.type === 'heading' ? 'bold' : 'normal'} ${fontSize}px "IBM Plex Sans Arabic", "Plus Jakarta Sans", sans-serif`;
          if (b.type === 'table' && b.rows?.length) {
            for (const row of b.rows) {
              ctx.fillStyle = row.isHeader ? '#e2e8f0' : '#f8fafc';
              ctx.fillRect(80, y - 26, width - 160, 42);
              ctx.fillStyle = '#0f172a';
              ctx.font = `${row.isHeader ? 'bold' : 'normal'} 20px "IBM Plex Sans Arabic", sans-serif`;
              ctx.fillText(row.cells.join('   |   '), x, y);
              y += 46;
            }
            y += 24;
          } else {
            ctx.fillText(b.text.slice(0, 110), x, y);
            y += fontSize * 1.65;
          }
        }
        const mime = format === 'png' ? 'image/png' : 'image/jpeg';
        const url = canvas.toDataURL(mime, 0.94);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${activeDoc.title.replace(/\s+/g, '_')}.${format}`;
        a.click();
        return;
      }

      const res = await apiFetch<{ file: ServerFileRecord; note?: string }>('/api/documents/export', {
        method: 'POST',
        body: JSON.stringify({
          title: activeDoc.title,
          format,
          direction: activeDoc.direction,
          detectedLanguage: activeDoc.detectedLanguage,
          blocks: blocks.map((b, i) => ({ ...b, order: i })),
          origin: 'ocr_export',
        }),
      });
      await downloadAuthenticatedFile(res.file.downloadUrl, res.file.name);
      if (res.note) setExportNote(res.note);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExportingFormat(null);
    }
  };

  const selectedBlock = blocks.find((b) => b.id === selectedBlockId) || blocks[0] || null;
  const wordTokens = useMemo(() => {
    const source =
      selectedBlock?.type === 'table'
        ? selectedBlock.rows?.flatMap((r) => r.cells).join(' ') || ''
        : selectedBlock?.text || '';
    return source.split(/\s+/).filter(Boolean).slice(0, 80);
  }, [selectedBlock]);

  return (
    <div className="h-[calc(100vh-4rem)] flex overflow-hidden">
      {/* Documents List Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-e border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void runOcrFile(f);
            }}
          />
          <button
            type="button"
            disabled={extracting}
            onClick={() => fileInputRef.current?.click()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span>{t.ocrUpload}</span>
          </button>
          <select
            aria-label="OCR Language Hint"
            value={languageHint}
            onChange={(e) => setLanguageHint(e.target.value as 'auto' | 'ar' | 'en' | 'mixed')}
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
          >
            <option value="auto">{lang === 'ar' ? 'كشف تلقائي (عربي / إنجليزي)' : 'Auto-detect (AR / EN)'}</option>
            <option value="ar">{lang === 'ar' ? 'العربية (RTL)' : 'Arabic (RTL)'}</option>
            <option value="en">{lang === 'ar' ? 'الإنجليزية (LTR)' : 'English (LTR)'}</option>
            <option value="mixed">{lang === 'ar' ? 'مستند مختلط' : 'Mixed AR + EN'}</option>
          </select>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-900">
          {docs.length === 0 ? (
            <p className="p-4 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {t.emptyOcrDocs}
            </p>
          ) : (
            docs.map((item) => (
              <div
                key={item.id}
                onClick={() => onSelectDoc(item.id)}
                className={`group flex items-center justify-between gap-2 px-3 py-2.5 cursor-pointer transition-colors ${
                  activeDocId === item.id
                    ? 'bg-slate-100 dark:bg-slate-900'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {item.title}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {item.detectedLanguage.toUpperCase()} · {item.tableCount || 0} {t.tables}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={t.delete}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteDoc(item.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-600 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main OCR Editor Workspace */}
      <div className="flex-1 flex flex-col min-w-0 bg-slate-50 dark:bg-slate-950">
        {/* Top Toolbar */}
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={extracting}
              onClick={() => void runOcrSample('invoice')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {t.ocrTryInvoice}
            </button>
            <button
              type="button"
              disabled={extracting}
              onClick={() => void runOcrSample('report')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {t.ocrTryReport}
            </button>
            {activeDoc && (
              <>
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={undoStack.length === 0}
                  title={t.ocrUndo}
                  className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={redoStack.length === 0}
                  title={t.ocrRedo}
                  className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowOriginal((s) => !s)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Columns className="w-3.5 h-3.5" />
                  <span>{showOriginal ? t.ocrHideOriginal : t.ocrCompareOriginal}</span>
                </button>
              </>
            )}
          </div>

          {activeDoc && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {saving ? t.ocrSaving : t.ocrAutoSaved}
            </span>
          )}
        </div>

        {/* TTS Bar */}
        {activeDoc && (
          <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/60 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void speakText(computePlainText(blocks))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{t.ocrReadAll}</span>
            </button>
            {isSpeaking && (
              <>
                <button
                  type="button"
                  onClick={togglePause}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  <span>{isPaused ? t.ocrResume : t.ocrPause}</span>
                </button>
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>{t.ocrStop}</span>
                </button>
              </>
            )}

            <select
              aria-label={t.ocrVoiceEngine}
              value={ttsEngine}
              onChange={(e) => setTtsEngine(e.target.value as 'browser' | 'gemini')}
              className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
            >
              <option value="browser">{lang === 'ar' ? 'أصوات النظام (فوري)' : 'System Voices (Instant)'}</option>
              <option value="gemini">{lang === 'ar' ? 'صوت Gemini الطبيعي (WAV)' : 'Gemini Neural Voice (WAV)'}</option>
            </select>

            {ttsEngine === 'gemini' ? (
              <select
                aria-label="Gemini Voice"
                value={geminiVoice}
                onChange={(e) => setGeminiVoice(e.target.value)}
                className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              >
                {['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            ) : (
              <select
                aria-label="System Voice"
                value={selectedVoiceURI}
                onChange={(e) => setSelectedVoiceURI(e.target.value)}
                className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 max-w-[180px]"
              >
                {voices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            )}

            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              <span>{t.ocrSpeed}: {speechRate.toFixed(1)}x</span>
              <input
                type="range"
                min="0.6"
                max="1.8"
                step="0.1"
                value={speechRate}
                onChange={(e) => setSpeechRate(Number(e.target.value))}
                className="w-20"
              />
            </label>
          </div>
        )}

        {errorMsg && (
          <div className="mx-4 mt-3 px-4 py-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {extracting ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8">
            <Loader2 className="w-7 h-7 animate-spin text-blue-700" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {t.ocrExtracting}
            </p>
          </div>
        ) : !activeDoc ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
            <div className="max-w-lg space-y-2">
              <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                {t.modTwoTitle}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {t.modTwoDesc}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-2xl w-full">
              <button
                type="button"
                onClick={() => void runOcrSample('invoice')}
                className="text-start rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-600 transition-colors"
              >
                <div className="h-44 overflow-hidden bg-slate-100 dark:bg-slate-800">
                  <img
                    src={SAMPLE_ASSETS.invoice}
                    alt="Bilingual Tax Invoice Sample"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top"
                  />
                </div>
                <div className="p-3.5">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {t.ocrTryInvoice}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Arabic RTL + English LTR · Invoice Table
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => void runOcrSample('report')}
                className="text-start rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-600 transition-colors"
              >
                <div className="h-44 overflow-hidden bg-slate-100 dark:bg-slate-800">
                  <img
                    src={SAMPLE_ASSETS.report}
                    alt="Engineering Report Sample"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top"
                  />
                </div>
                <div className="p-3.5">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {t.ocrTryReport}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Structured Headings · Metrics Table
                  </p>
                </div>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
            {/* Original Image Side-by-Side Comparison */}
            {showOriginal && (
              <div className="lg:w-5/12 border-b lg:border-b-0 lg:border-e border-slate-200 dark:border-slate-800 bg-slate-200/50 dark:bg-slate-900/50 overflow-y-auto p-4 flex flex-col items-center">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt={activeDoc.sourceFileName}
                    referrerPolicy="no-referrer"
                    className="max-w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white"
                  />
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-12 text-center">
                    {activeDoc.sourceFileName}
                  </p>
                )}
              </div>
            )}

            {/* Structured Interactive Document Editor */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Word-level click-to-pronounce strip */}
              {wordTokens.length > 0 && (
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Volume2 className="w-3.5 h-3.5 text-blue-700" />
                    <span>{t.ocrWordHint}</span>
                  </div>
                  <div
                    dir={selectedBlock?.direction || activeDoc.direction}
                    className="flex flex-wrap gap-1.5"
                  >
                    {wordTokens.map((word, idx) => (
                      <button
                        key={`${word}_${idx}`}
                        type="button"
                        onClick={() => void speakText(word, word)}
                        className={`px-2 py-0.5 text-xs rounded border transition-colors ${
                          speakingWord === word
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-blue-600'
                        }`}
                      >
                        {word}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Fidelity Disclosure */}
              {activeDoc.fidelityNotes && (
                <p className="text-xs text-slate-600 dark:text-slate-400 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 leading-relaxed">
                  {activeDoc.fidelityNotes}
                </p>
              )}

              {/* Blocks Editor */}
              <div className="space-y-4">
                {blocks.map((block) => {
                  const isSelected = block.id === selectedBlockId;
                  return (
                    <div
                      key={block.id}
                      onClick={() => setSelectedBlockId(block.id)}
                      className={`rounded-xl border bg-white dark:bg-slate-900 p-4 space-y-3 transition-colors ${
                        isSelected
                          ? 'border-blue-600 dark:border-blue-500'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase me-1">
                            {block.type}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateBlock(block.id, {
                                direction: block.direction === 'rtl' ? 'ltr' : 'rtl',
                                alignment: block.direction === 'rtl' ? 'left' : 'right',
                              })
                            }
                            className="px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                          >
                            {block.direction.toUpperCase()}
                          </button>
                          <button
                            type="button"
                            onClick={() => updateBlock(block.id, { bold: !block.bold })}
                            className={`p-1 rounded border ${
                              block.bold
                                ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900'
                                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <Bold className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateBlock(block.id, { italic: !block.italic })}
                            className={`p-1 rounded border ${
                              block.italic
                                ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900'
                                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <Italic className="w-3 h-3" />
                          </button>
                          {([
                            ['left', AlignLeft],
                            ['center', AlignCenter],
                            ['right', AlignRight],
                            ['justify', AlignJustify],
                          ] as const).map(([align, Icon]) => (
                            <button
                              key={align}
                              type="button"
                              onClick={() => updateBlock(block.id, { alignment: align })}
                              className={`p-1 rounded border ${
                                block.alignment === align
                                  ? 'bg-slate-200 dark:bg-slate-700 border-slate-400'
                                  : 'border-slate-300 dark:border-slate-700 text-slate-500'
                              }`}
                            >
                              <Icon className="w-3 h-3" />
                            </button>
                          ))}
                          <input
                            type="color"
                            aria-label="Text Color"
                            value={block.color || '#0f172a'}
                            onChange={(e) => updateBlock(block.id, { color: e.target.value })}
                            className="w-6 h-6 rounded border border-slate-300 cursor-pointer"
                          />
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            title="Speak block"
                            onClick={() =>
                              void speakText(
                                block.type === 'table'
                                  ? block.rows?.map((r) => r.cells.join(', ')).join('. ') || ''
                                  : block.text
                              )
                            }
                            className="p-1 text-slate-500 hover:text-blue-700"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title={t.delete}
                            onClick={() => void removeBlock(block.id)}
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {block.type === 'table' && block.rows ? (
                        <div className="overflow-x-auto space-y-2">
                          <table dir={block.direction} className="w-full border-collapse text-xs">
                            <tbody>
                              {block.rows.map((row, rIdx) => (
                                <tr key={rIdx}>
                                  {row.cells.map((cell, cIdx) => (
                                    <td
                                      key={cIdx}
                                      className={`border border-slate-300 dark:border-slate-700 p-0 ${
                                        row.isHeader || rIdx === 0
                                          ? 'bg-slate-100 dark:bg-slate-800 font-semibold'
                                          : ''
                                      }`}
                                    >
                                      <input
                                        type="text"
                                        value={cell}
                                        onChange={(e) =>
                                          updateTableCell(block.id, rIdx, cIdx, e.target.value)
                                        }
                                        className="w-full px-2.5 py-2 bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none focus:bg-blue-50/60 dark:focus:bg-blue-950/30 tabular-nums"
                                      />
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          <button
                            type="button"
                            onClick={() => {
                              const cols = block.rows?.[0]?.cells.length || 2;
                              updateBlock(block.id, {
                                rows: [...(block.rows || []), { cells: Array(cols).fill('') }],
                              });
                            }}
                            className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-400 hover:underline"
                          >
                            <Plus className="w-3 h-3" />
                            <span>{lang === 'ar' ? 'إضافة صف' : 'Add row'}</span>
                          </button>
                        </div>
                      ) : (
                        <textarea
                          dir={block.direction}
                          rows={Math.max(2, Math.ceil(block.text.length / 80))}
                          value={block.text}
                          onChange={(e) => updateBlock(block.id, { text: e.target.value })}
                          className={`w-full resize-y bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none leading-relaxed ${
                            block.type === 'heading' ? 'text-lg font-semibold' : 'text-sm'
                          } ${block.bold ? 'font-semibold' : ''} ${block.italic ? 'italic' : ''}`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Add Block Controls */}
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => addBlock('heading')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900"
                >
                  <Heading2 className="w-3.5 h-3.5" />
                  <span>{t.ocrAddHeading}</span>
                </button>
                <button
                  type="button"
                  onClick={() => addBlock('paragraph')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.ocrAddParagraph}</span>
                </button>
                <button
                  type="button"
                  onClick={() => addBlock('table')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900"
                >
                  <Table2 className="w-3.5 h-3.5" />
                  <span>{t.ocrAddTable}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Export Footer */}
        {activeDoc && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
            {exportNote && (
              <p className="text-xs text-amber-700 dark:text-amber-400">{exportNote}</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400 me-1">
                {t.exportAs}:
              </span>
              {(['docx', 'xlsx', 'pptx', 'pdf', 'html', 'txt', 'png', 'jpg'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  disabled={Boolean(exportingFormat)}
                  onClick={() => void handleExport(fmt)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:border-blue-600 disabled:opacity-50 whitespace-nowrap"
                >
                  {exportingFormat === fmt ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{fmt.toUpperCase()}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
