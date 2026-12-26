export type ProviderId = 'gemini' | 'openai' | 'anthropic' | 'deepseek' | 'qwen';

export interface ProviderCapabilities {
  text: boolean;
  vision: boolean;
  documents: boolean;
  audio: boolean;
  video: boolean;
  searchGrounding: boolean;
  tts: boolean;
  imageGen: boolean;
}

export interface ProviderModelInfo {
  id: string;
  label: string;
  contextWindow: string;
  notes?: string;
}

export interface ChatAttachmentInput {
  name: string;
  mimeType: string;
  dataBase64?: string;
  extractedText?: string;
  category: string;
}

export interface ChatTurnInput {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  model: string;
  systemInstruction?: string;
  history: ChatTurnInput[];
  prompt: string;
  attachments?: ChatAttachmentInput[];
  enableSearchGrounding?: boolean;
  language?: 'en' | 'ar' | 'mixed';
  apiKey?: string | null;
  baseUrl?: string;
}

export interface GroundingSource {
  title: string;
  url: string;
}

export interface ChatResponse {
  text: string;
  provider: ProviderId;
  model: string;
  sources: GroundingSource[];
  warnings: string[];
}

export interface AIProviderAdapter {
  readonly id: ProviderId;
  readonly name: string;
  readonly managedByServer: boolean;
  readonly defaultModel: string;
  readonly defaultBaseUrl?: string;
  readonly models: ProviderModelInfo[];
  readonly capabilities: ProviderCapabilities;
  chat(req: ChatRequest): Promise<ChatResponse>;
  testConnection(params: { apiKey?: string | null; baseUrl?: string; model?: string }): Promise<{
    ok: boolean;
    message: string;
    latencyMs: number;
  }>;
}
