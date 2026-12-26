import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  Download,
  FileAudio,
  Loader2,
  Pencil,
  Search,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  apiFetch,
  downloadAuthenticatedFile,
  type ServerFileRecord,
  type ServerQueueJob,
} from '../lib/api';
import { ACCEPT_ATTRIBUTE, formatBytes, validateBatchFiles } from '../lib/fileValidation';
import { TRANSLATIONS, type Lang } from '../lib/i18n';

interface FilesViewProps {
  lang: Lang;
}

export const FilesView: React.FC<FilesViewProps> = ({ lang }) => {
  const t = TRANSLATIONS[lang];
  const [files, setFiles] = useState<ServerFileRecord[]>([]);
  const [jobs, setJobs] = useState<ServerQueueJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [filterOrigin, setFilterOrigin] = useState<'all' | 'upload' | 'generated' | 'ocr_export'>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [fRes, jRes] = await Promise.all([
        apiFetch<{ files: ServerFileRecord[] }>('/api/files'),
        apiFetch<{ jobs: ServerQueueJob[] }>('/api/jobs'),
      ]);
      setFiles(fRes.files);
      setJobs(jRes.jobs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load workspace files.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((f) => {
      if (filterOrigin !== 'all' && f.origin !== filterOrigin) return false;
      if (q && !f.name.toLowerCase().includes(q) && !f.format.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [files, filterOrigin, search]);

  const handleUploadBatch = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const { valid, errors } = validateBatchFiles(fileList);
    if (errors.length > 0) setErrorMsg(errors.join(' '));
    if (valid.length === 0) return;

    setUploading(true);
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

      setStatusMsg(
        lang === 'ar'
          ? `تمت إضافة ${res.accepted.length} ملفًا إلى طابور المعالجة.`
          : `Queued ${res.accepted.length} file(s) for processing.`
      );
      await loadData();
      setTimeout(() => void loadData(), 1800);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleBundleZip = async () => {
    if (selectedIds.size === 0) return;
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ file: ServerFileRecord }>('/api/files/bundle-zip', {
        method: 'POST',
        body: JSON.stringify({ fileIds: Array.from(selectedIds) }),
      });
      await downloadAuthenticatedFile(res.file.downloadUrl, res.file.name);
      setSelectedIds(new Set());
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ZIP compression failed.');
    }
  };

  const handleRename = async (id: string) => {
    if (!editName.trim()) return;
    try {
      await apiFetch(`/api/files/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: editName.trim() }),
      });
      setEditingId(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Rename failed.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/files/${id}`, { method: 'DELETE' });
      setFiles((prev) => prev.filter((f) => f.id !== id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {t.filesTitle}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Documents · Spreadsheets · Presentations · Images · Audio · Video (max 30 files/batch, 50 MB/file)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={() => void handleBundleZip()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-blue-600 whitespace-nowrap"
            >
              <Archive className="w-4 h-4" />
              <span>
                {t.filesBundleZip} ({selectedIds.size})
              </span>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPT_ATTRIBUTE}
            className="hidden"
            onChange={(e) => void handleUploadBatch(e.target.files)}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            <span>{t.filesUploadBtn}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-2.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {statusMsg && (
        <div className="px-4 py-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900">
          {([
            ['all', t.allCategories],
            ['upload', t.uploads],
            ['generated', t.generated],
            ['ocr_export', t.ocrExports],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterOrigin(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filterOrigin === key
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.searchFiles}
            className="w-full ps-9 pe-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Files Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        {loading ? (
          <div className="p-10 flex items-center justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            {t.filesEmpty}
          </div>
        ) : (
          <table className="w-full text-xs text-start">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="p-3 w-10"></th>
                <th className="p-3 text-start font-medium">Name</th>
                <th className="p-3 text-start font-medium">Format</th>
                <th className="p-3 text-start font-medium">Origin</th>
                <th className="p-3 text-end font-medium">Size</th>
                <th className="p-3 text-end font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((f) => (
                <tr key={f.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="p-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(f.id)}
                      onChange={() => toggleSelect(f.id)}
                      aria-label={`Select ${f.name}`}
                    />
                  </td>
                  <td className="p-3 font-medium text-slate-900 dark:text-slate-100">
                    {editingId === f.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <button type="button" onClick={() => void handleRename(f.id)} className="text-emerald-600">
                          <Check className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => setEditingId(null)} className="text-slate-400">
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <span className="truncate block max-w-xs">{f.name}</span>
                    )}
                  </td>
                  <td className="p-3 text-slate-600 dark:text-slate-400">{f.format}</td>
                  <td className="p-3 text-slate-600 dark:text-slate-400">{f.origin.replace('_', ' ')}</td>
                  <td className="p-3 text-end text-slate-600 dark:text-slate-400 tabular-nums">
                    {formatBytes(f.sizeBytes)}
                  </td>
                  <td className="p-3">
                    <div className="flex items-center justify-end gap-2">
                      {f.category === 'audio' && (
                        <button
                          type="button"
                          title={t.transcribeAudio}
                          onClick={async () => {
                            setStatusMsg(lang === 'ar' ? 'استخدم المساعد الذكي أو قسم رفع الصوت للتفريغ.' : 'Audio ready for Gemini transcription in Chat.');
                          }}
                          className="p-1 text-slate-500 hover:text-blue-700"
                        >
                          <FileAudio className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        title={t.rename}
                        onClick={() => {
                          setEditingId(f.id);
                          setEditName(f.name);
                        }}
                        className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title={t.download}
                        onClick={() => void downloadAuthenticatedFile(f.downloadUrl, f.name)}
                        className="p-1 text-blue-700 dark:text-blue-400 hover:opacity-80"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title={t.delete}
                        onClick={() => void handleDelete(f.id)}
                        className="p-1 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Processing Queue History */}
      {jobs.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.queueTitle}
          </h2>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {jobs.slice(0, 12).map((job) => (
              <div key={job.id} className="px-4 py-3 flex items-center justify-between gap-4 text-xs">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900 dark:text-slate-100 truncate">{job.fileName}</p>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                    {job.operation} · {job.summary || job.errorMessage || job.status}
                  </p>
                </div>
                <span className="font-medium tabular-nums shrink-0 text-slate-700 dark:text-slate-300">
                  {job.status} ({job.progress}%)
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
