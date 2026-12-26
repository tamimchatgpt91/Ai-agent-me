import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Download,
  Globe,
  Loader2,
  Paperclip,
  Plus,
  Send,
  Trash2,
  X,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  apiFetch,
  downloadAuthenticatedFile,
  type ProviderId,
  type ProviderSummary,
  type ServerFileRecord,
  type ServerQueueJob,
} from '../lib/api';
import { ACCEPT_ATTRIBUTE, formatBytes, validateBatchFiles } from '../lib/fileValidation';
import { detectDirection, TRANSLATIONS, type Lang } from '../lib/i18n';
import type { User } from 'firebase/auth';

interface StoredMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  provider: ProviderId;
  model: string;
  sources?: Array<{ title: string; url: string }>;
  attachments?: Array<{ name: string; mimeType: string; size: number; category: string }>;
  generatedFiles?: Array<{ id: string; name: string; format: string; downloadUrl: string }>;
}

interface ConversationRow {
  id: string;
  title: string;
  activeProvider: ProviderId;
  activeModel: string;
  messageCount: number;
  lastPreview?: string;
}

interface ChatViewProps {
  lang: Lang;
  user: User;
  providers: ProviderSummary[];
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
  onSignInRequired?: () => void;
  onOpenProviders: () => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  lang,
  user,
  providers,
  activeConversationId,
  onSelectConversation,
  onOpenProviders,
}) => {
  const t = TRANSLATIONS[lang];
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>('gemini');
  const [selectedModel, setSelectedModel] = useState<string>('gemini-helium');
  const [enableGrounding, setEnableGrounding] = useState<boolean>(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [pendingAttachments, setPendingAttachments] = useState<ServerFileRecord[]>([]);
  const [uploadingBatch, setUploadingBatch] = useState(false);
  const [batchJobs, setBatchJobs] = useState<ServerQueueJob[]>([]);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const currentProviderObj = providers.find((p) => p.id === selectedProvider) || providers[0];

  // Live sync user's conversations
  useEffect(() => {
    const q = query(
      collection(db, 'conversations'),
      where('ownerId', '==', user.uid),
      orderBy('updatedAt', 'desc'),
      limit(40)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: ConversationRow[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || 'New Chat'),
            activeProvider: (data.activeProvider as ProviderId) || 'gemini',
            activeModel: String(data.activeModel || 'gemini-helium'),
            messageCount: Number(data.messageCount || 0),
            lastPreview: typeof data.lastPreview === 'string' ? data.lastPreview : undefined,
          };
        });
        setConversations(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'conversations')
    );
    return unsub;
  }, [user.uid]);

  // Live sync messages for the active conversation
  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'conversations', activeConversationId, 'messages'),
      where('ownerId', '==', user.uid),
      orderBy('createdAt', 'asc'),
      limit(120)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMessages(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              role: data.role === 'assistant' ? 'assistant' : 'user',
              content: String(data.content || ''),
              provider: (data.provider as ProviderId) || 'gemini',
              model: String(data.model || 'gemini-helium'),
              sources: Array.isArray(data.sources) ? data.sources : [],
              attachments: Array.isArray(data.attachments) ? data.attachments : [],
              generatedFiles: Array.isArray(data.generatedFiles) ? data.generatedFiles : [],
            };
          })
        );
      },
      (err) =>
        handleFirestoreError(err, OperationType.LIST, `conversations/${activeConversationId}/messages`)
    );
    return unsub;
  }, [activeConversationId, user.uid]);

  // Sync provider/model selector when switching conversation
  useEffect(() => {
    if (!activeConversationId) return;
    const match = conversations.find((c) => c.id === activeConversationId);
    if (match) {
      setSelectedProvider(match.activeProvider);
      setSelectedModel(match.activeModel);
    }
  }, [activeConversationId, conversations]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const handleCreateConversation = async (firstTitle?: string): Promise<string> => {
    const title = (firstTitle || t.newChat).slice(0, 120);
    try {
      const ref = await addDoc(collection(db, 'conversations'), {
        ownerId: user.uid,
        title,
        activeProvider: selectedProvider,
        activeModel: selectedModel,
        language: lang,
        messageCount: 0,
        lastPreview: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      onSelectConversation(ref.id);
      return ref.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'conversations');
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'conversations', id));
      if (activeConversationId === id) {
        onSelectConversation(null);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `conversations/${id}`);
    }
  };

  const handleProviderChange = async (providerId: ProviderId) => {
    const p = providers.find((item) => item.id === providerId);
    const nextModel = p?.selectedModel || p?.defaultModel || 'gemini-helium';
    setSelectedProvider(providerId);
    setSelectedModel(nextModel);
    if (activeConversationId) {
      try {
        await updateDoc(doc(db, 'conversations', activeConversationId), {
          activeProvider: providerId,
          activeModel: nextModel,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `conversations/${activeConversationId}`);
      }
    }
  };

  const handleModelChange = async (modelId: string) => {
    setSelectedModel(modelId);
    if (activeConversationId) {
      try {
        await updateDoc(doc(db, 'conversations', activeConversationId), {
          activeModel: modelId,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `conversations/${activeConversationId}`);
      }
    }
  };

  const handleBatchUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    const { valid, errors } = validateBatchFiles(fileList);
    if (errors.length > 0) {
      setErrorMsg(errors.join(' '));
    }
    if (valid.length === 0) return;

    setUploadingBatch(true);
    try {
      const formData = new FormData();
      formData.append('operation', 'index');
      for (const f of valid) formData.append('files', f);

      const res = await apiFetch<{
        batchId: string;
        accepted: ServerFileRecord[];
        rejected: Array<{ name: string; reason: string }>;
        jobs: ServerQueueJob[];
      }>('/api/files/upload', { method: 'POST', body: formData });

      setPendingAttachments((prev) => [...prev, ...res.accepted].slice(0, 30));
      setBatchJobs(res.jobs);
      if (res.rejected.length > 0) {
        setErrorMsg(res.rejected.map((r) => `${r.name}: ${r.reason}`).join(' | '));
      }

      // Poll batch queue status once or twice until complete
      const poll = async (attempt: number) => {
        if (attempt > 6) return;
        await new Promise((r) => setTimeout(r, 1200));
        try {
          const jRes = await apiFetch<{ jobs: ServerQueueJob[] }>(
            `/api/jobs?batchId=${encodeURIComponent(res.batchId)}`
          );
          setBatchJobs(jRes.jobs);
          if (jRes.jobs.some((j) => j.status === 'queued' || j.status === 'processing')) {
            void poll(attempt + 1);
          }
        } catch {
          // ignore transient poll error
        }
      };
      void poll(1);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingBatch(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    setErrorMsg(null);
    setWarnings([]);
    setSending(true);

    try {
      let convId = activeConversationId;
      if (!convId) {
        convId = await handleCreateConversation(trimmed.slice(0, 60));
      }

      const attachmentsMeta = pendingAttachments.map((f) => ({
        name: f.name,
        mimeType: f.mimeType,
        size: f.sizeBytes,
        category: f.category,
      }));
      const attachmentIds = pendingAttachments.map((f) => f.id);

      await addDoc(collection(db, 'conversations', convId, 'messages'), {
        ownerId: user.uid,
        conversationId: convId,
        role: 'user',
        content: trimmed,
        provider: selectedProvider,
        model: selectedModel,
        attachments: attachmentsMeta,
        createdAt: serverTimestamp(),
      });

      setInput('');
      setPendingAttachments([]);

      const historyPayload = messages.slice(-16).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const aiResp = await apiFetch<{
        text: string;
        provider: ProviderId;
        model: string;
        sources: Array<{ title: string; url: string }>;
        warnings: string[];
      }>('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          provider: selectedProvider,
          model: selectedModel,
          prompt: trimmed,
          history: historyPayload,
          attachmentFileIds: attachmentIds,
          enableSearchGrounding: enableGrounding && Boolean(currentProviderObj?.capabilities.searchGrounding),
          language: lang,
        }),
      });

      if (aiResp.warnings?.length) {
        setWarnings(aiResp.warnings);
      }

      await addDoc(collection(db, 'conversations', convId, 'messages'), {
        ownerId: user.uid,
        conversationId: convId,
        role: 'assistant',
        content: aiResp.text.slice(0, 44000),
        provider: aiResp.provider,
        model: aiResp.model,
        sources: (aiResp.sources || []).slice(0, 15),
        createdAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'conversations', convId), {
        title: messages.length === 0 ? trimmed.slice(0, 80) : undefined,
        activeProvider: aiResp.provider,
        activeModel: aiResp.model,
        messageCount: messages.length + 2,
        lastPreview: aiResp.text.slice(0, 180),
        updatedAt: serverTimestamp(),
      }).catch(() =>
        updateDoc(doc(db, 'conversations', convId!), {
          activeProvider: aiResp.provider,
          activeModel: aiResp.model,
          messageCount: messages.length + 2,
          lastPreview: aiResp.text.slice(0, 180),
          updatedAt: serverTimestamp(),
        })
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleExportMessage = async (
    msg: StoredMessage,
    format: 'docx' | 'xlsx' | 'pptx' | 'pdf' | 'html' | 'txt'
  ) => {
    const key = `${msg.id}_${format}`;
    setExportingKey(key);
    setErrorMsg(null);
    try {
      const dir = detectDirection(msg.content);
      const res = await apiFetch<{ file: ServerFileRecord; note?: string }>('/api/documents/export', {
        method: 'POST',
        body: JSON.stringify({
          title: `Bayan_${format.toUpperCase()}_${new Date().toISOString().slice(0, 10)}`,
          format,
          direction: dir,
          detectedLanguage: dir === 'rtl' ? 'ar' : 'en',
          markdown: msg.content,
          origin: 'generated',
        }),
      });
      await downloadAuthenticatedFile(res.file.downloadUrl, res.file.name);
      if (res.note) setWarnings([res.note]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExportingKey(null);
    }
  };

  return (
    <div className="h-[calc(100vh-4rem)] flex overflow-hidden">
      {/* Left/Start Conversations Sidebar */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col border-e border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => void handleCreateConversation()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{t.newChat}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-900">
          {conversations.length === 0 ? (
            <p className="p-4 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {t.emptyConversations}
            </p>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                className={`group flex items-center justify-between gap-2 px-3 py-2.5 cursor-pointer transition-colors ${
                  activeConversationId === conv.id
                    ? 'bg-slate-100 dark:bg-slate-900'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
                }`}
                onClick={() => onSelectConversation(conv.id)}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {conv.title}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {conv.activeProvider} · {conv.messageCount}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={t.delete}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteConversation(conv.id);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-600 transition-opacity shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Chat Pane */}
      <div className="flex-1 flex flex-col min-w-0 bg-slate-50 dark:bg-slate-950">
        {/* Toolbar: Provider & Model Selector */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="AI Provider"
              value={selectedProvider}
              onChange={(e) => void handleProviderChange(e.target.value as ProviderId)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.configured ? t.connected : t.unconfigured})
                </option>
              ))}
            </select>

            <select
              aria-label="AI Model"
              value={selectedModel}
              onChange={(e) => void handleModelChange(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {(currentProviderObj?.models || [{ id: 'gemini-helium', label: 'Gemini Helium' }]).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>

            {currentProviderObj && !currentProviderObj.configured && (
              <button
                type="button"
                onClick={onOpenProviders}
                className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0"
              >
                {lang === 'ar' ? 'إعداد المفتاح' : 'Configure key'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            {currentProviderObj?.capabilities.searchGrounding && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap shrink-0">
                <input
                  type="checkbox"
                  checked={enableGrounding}
                  onChange={(e) => setEnableGrounding(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <Globe className="w-3.5 h-3.5 text-slate-500" />
                <span>{t.searchGrounding}</span>
              </label>
            )}
          </div>
        </div>

        {/* Alerts & Capability Warnings */}
        {errorMsg && (
          <div className="mx-4 mt-3 px-4 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {errorMsg}
            </span>
            <button type="button" onClick={() => setErrorMsg(null)} aria-label="Dismiss">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {warnings.length > 0 && (
          <div className="mx-4 mt-3 px-4 py-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-300 flex items-start justify-between gap-2">
            <div className="space-y-1">
              <p className="font-medium">{t.limitations}</p>
              {warnings.map((w, i) => (
                <p key={i}>{w}</p>
              ))}
            </div>
            <button type="button" onClick={() => setWarnings([])} aria-label="Dismiss">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-4 py-6 space-y-6">
          {messages.length === 0 ? (
            <div className="max-w-xl mx-auto text-center py-16 space-y-4">
              <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                {t.modOneTitle}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {t.modOneDesc}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 text-start">
                {[
                  lang === 'ar'
                    ? 'لخص المستندات المرفقة واستخرج جدول مقارنة'
                    : 'Summarize attached files into a comparison table',
                  lang === 'ar'
                    ? 'ابحث عن أحدث معايير تطوير تطبيقات Android 12+ وGoogle Play'
                    : 'Search latest Android 12+ and Google Play target API updates',
                ].map((sample, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setInput(sample)}
                    className="p-3.5 text-xs text-slate-700 dark:text-slate-300 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-600/50 transition-colors"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-4xl mx-auto space-y-6">
              {messages.map((msg) => {
                const msgDir = detectDirection(msg.content);
                return (
                  <article
                    key={msg.id}
                    dir={msgDir}
                    className={`rounded-xl border p-4 sm:p-5 space-y-3 ${
                      msg.role === 'user'
                        ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                        : 'bg-slate-100/70 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {msg.role === 'user' ? user.displayName || 'You' : msg.model}
                      </span>
                      <span>
                        {msg.provider} · {msg.role === 'user' ? 'Prompt' : 'Response'}
                      </span>
                    </div>

                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {msg.attachments.map((a) => `${a.name} (${formatBytes(a.size)})`).join(' · ')}
                      </div>
                    )}

                    <div className="prose prose-sm dark:prose-invert max-w-none leading-relaxed text-slate-900 dark:text-slate-100 overflow-x-auto">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                    </div>

                    {msg.sources && msg.sources.length > 0 && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {t.sources}
                        </p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {msg.sources.map((src, sIdx) => (
                            <a
                              key={sIdx}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-400 hover:underline max-w-xs truncate"
                            >
                              <ExternalLink className="w-3 h-3 shrink-0" />
                              <span className="truncate">{src.title || src.url}</span>
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    {msg.role === 'assistant' && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {t.exportAs}:
                        </span>
                        {(['docx', 'xlsx', 'pptx', 'pdf', 'html', 'txt'] as const).map((fmt) => {
                          const busy = exportingKey === `${msg.id}_${fmt}`;
                          return (
                            <button
                              key={fmt}
                              type="button"
                              disabled={Boolean(exportingKey)}
                              onClick={() => void handleExportMessage(msg, fmt)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-blue-600 transition-colors disabled:opacity-50 whitespace-nowrap"
                            >
                              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                              <span>{fmt.toUpperCase()}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}

              {sending && (
                <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-400 px-2">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
                  <span>{t.thinking}</span>
                </div>
              )}
              <div ref={endRef} />
            </div>
          )}
        </div>

        {/* Batch Queue Bar */}
        {batchJobs.length > 0 && batchJobs.some((j) => j.status === 'queued' || j.status === 'processing') && (
          <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between tabular-nums">
            <span>
              {t.queueTitle}: {batchJobs.filter((j) => j.status === 'completed').length} / {batchJobs.length}
            </span>
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => void handleSend(e)}
          className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
        >
          {pendingAttachments.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700 dark:text-slate-300 max-h-20 overflow-y-auto">
              {pendingAttachments.map((f) => (
                <span
                  key={f.id}
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <span className="truncate max-w-[160px]">{f.name}</span>
                  <button
                    type="button"
                    onClick={() => setPendingAttachments((prev) => prev.filter((item) => item.id !== f.id))}
                    aria-label="Remove attachment"
                  >
                    <X className="w-3 h-3 text-slate-400 hover:text-red-600" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="max-w-4xl mx-auto flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPT_ATTRIBUTE}
              className="hidden"
              onChange={(e) => void handleBatchUpload(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingBatch}
              title={t.attachFiles}
              className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              {uploadingBatch ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}
            </button>

            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={t.chatPlaceholder}
              className="flex-1 resize-none px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />

            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="h-10 px-4 shrink-0 inline-flex items-center gap-2 rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{t.send}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
