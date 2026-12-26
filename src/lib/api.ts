import { auth } from './firebase';

export type ProviderId = 'gemini' | 'openai' | 'anthropic' | 'deepseek' | 'qwen';

export interface ProviderSummary {
  id: ProviderId;
  name: string;
  managedByServer: boolean;
  defaultModel: string;
  defaultBaseUrl: string;
  models: Array<{ id: string; label: string; contextWindow: string; notes?: string }>;
  capabilities: {
    text: boolean;
    vision: boolean;
    documents: boolean;
    audio: boolean;
    video: boolean;
    searchGrounding: boolean;
    tts: boolean;
    imageGen: boolean;
  };
  configured: boolean;
  keySource: 'server_runtime' | 'user_encrypted' | 'server_env' | 'none';
  keyHint: string;
  baseUrl: string;
  selectedModel: string;
  enabled: boolean;
  updatedAt: string | null;
}

export interface ServerFileRecord {
  id: string;
  ownerId: string;
  name: string;
  mimeType: string;
  category: 'document' | 'spreadsheet' | 'presentation' | 'image' | 'audio' | 'video' | 'archive' | 'export';
  sizeBytes: number;
  origin: 'upload' | 'generated' | 'ocr_export';
  format: string;
  batchId?: string;
  downloadUrl: string;
  createdAt: string;
}

export interface ServerQueueJob {
  id: string;
  batchId: string;
  fileName: string;
  operation: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress: number;
  attempts: number;
  outputFileId?: string;
  errorMessage?: string;
  summary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OcrBlock {
  id: string;
  order: number;
  type: 'heading' | 'paragraph' | 'table' | 'list' | 'formula';
  level?: number;
  direction: 'rtl' | 'ltr';
  alignment: 'left' | 'center' | 'right' | 'justify';
  color?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  text: string;
  rows?: Array<{ cells: string[]; isHeader?: boolean }>;
}

async function getBearerHeader(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const authHeader = await getBearerHeader();
  const isFormData = init?.body instanceof FormData;
  const headers: Record<string, string> = {
    ...authHeader,
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...((init?.headers as Record<string, string>) || {}),
  };

  const resp = await fetch(path, { ...init, headers });
  if (!resp.ok) {
    let msg = `Request failed (${resp.status})`;
    try {
      const errJson = (await resp.json()) as { error?: string };
      if (errJson.error) msg = errJson.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }
  return (await resp.json()) as T;
}

export async function downloadAuthenticatedFile(url: string, fileName: string): Promise<void> {
  const authHeader = await getBearerHeader();
  const resp = await fetch(url, { headers: authHeader });
  if (!resp.ok) {
    throw new Error(`Download failed (${resp.status}).`);
  }
  const blob = await resp.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}
