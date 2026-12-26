import type {
  AIProviderAdapter,
  ChatRequest,
  ChatResponse,
  ProviderCapabilities,
  ProviderId,
  ProviderModelInfo,
} from './types.ts';

function validateExternalBaseUrl(raw: string, fallback: string): string {
  const candidate = (raw || fallback).trim().replace(/\/+$/, '');
  const parsed = new URL(candidate);
  if (parsed.protocol !== 'https:') {
    throw new Error('Provider base URL must use HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '169.254.169.254' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    throw new Error('Private or loopback provider URLs are not permitted.');
  }
  return candidate;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 45000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      throw new Error('Provider request timed out. Please retry.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function createOpenAICompatibleAdapter(config: {
  id: Exclude<ProviderId, 'gemini' | 'anthropic'>;
  name: string;
  defaultBaseUrl: string;
  envKeyName: string;
  defaultModel: string;
  models: ProviderModelInfo[];
  capabilities: ProviderCapabilities;
}): AIProviderAdapter {
  return {
    id: config.id,
    name: config.name,
    managedByServer: false,
    defaultModel: config.defaultModel,
    defaultBaseUrl: config.defaultBaseUrl,
    models: config.models,
    capabilities: config.capabilities,

    async chat(req: ChatRequest): Promise<ChatResponse> {
      const apiKey = (req.apiKey || process.env[config.envKeyName] || '').trim();
      if (!apiKey) {
        throw new Error(
          `${config.name} API key is not configured. Open Provider Settings to add your key.`
        );
      }

      const baseUrl = validateExternalBaseUrl(req.baseUrl || '', config.defaultBaseUrl);
      const warnings: string[] = [];

      if (req.enableSearchGrounding && !config.capabilities.searchGrounding) {
        warnings.push(`${config.name} does not provide built-in Google Search grounding; answer generated from model knowledge.`);
      }

      const messages: Array<{ role: string; content: unknown }> = [];
      if (req.systemInstruction) {
        messages.push({ role: 'system', content: req.systemInstruction });
      }
      for (const h of req.history.slice(-20)) {
        messages.push({ role: h.role, content: h.content });
      }

      const userParts: Array<Record<string, unknown>> = [];
      for (const att of req.attachments || []) {
        if (att.extractedText) {
          userParts.push({
            type: 'text',
            text: `[Attached file: ${att.name}]\n${att.extractedText.slice(0, 28000)}`,
          });
        } else if (att.dataBase64 && att.mimeType.startsWith('image/')) {
          if (config.capabilities.vision) {
            userParts.push({
              type: 'image_url',
              image_url: { url: `data:${att.mimeType};base64,${att.dataBase64}` },
            });
          } else {
            warnings.push(
              `${config.name} (${req.model}) does not support direct image inspection for "${att.name}". Switch to Gemini or OpenAI for image inputs.`
            );
          }
        } else if (att.dataBase64) {
          warnings.push(
            `${config.name} cannot directly process binary ${att.mimeType} ("${att.name}"). Switch to Google Gemini for native PDF, audio, or video understanding.`
          );
        }
      }
      userParts.push({ type: 'text', text: req.prompt });

      const userContent =
        userParts.length === 1 && userParts[0].type === 'text'
          ? userParts[0].text
          : userParts;

      messages.push({ role: 'user', content: userContent });

      const model = req.model || config.defaultModel;
      const resp = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ model, messages }),
      });

      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        if (resp.status === 401 || resp.status === 403) {
          throw new Error(`${config.name} rejected the API key (${resp.status}). Please verify your key in Provider Settings.`);
        }
        if (resp.status === 429) {
          throw new Error(`${config.name} rate limit or quota exceeded (429). Please wait and retry.`);
        }
        throw new Error(`${config.name} error (${resp.status}): ${errBody.slice(0, 260)}`);
      }

      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content || '';
      return { text, provider: config.id, model, sources: [], warnings };
    },

    async testConnection({ apiKey, baseUrl, model }) {
      const start = Date.now();
      const key = (apiKey || process.env[config.envKeyName] || '').trim();
      if (!key) {
        return {
          ok: false,
          message: `No API key configured for ${config.name}.`,
          latencyMs: Date.now() - start,
        };
      }
      try {
        const url = validateExternalBaseUrl(baseUrl || '', config.defaultBaseUrl);
        const resp = await fetchWithTimeout(
          `${url}/chat/completions`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${key}`,
            },
            body: JSON.stringify({
              model: model || config.defaultModel,
              messages: [{ role: 'user', content: 'Reply OK.' }],
              max_tokens: 8,
            }),
          },
          15000
        );
        if (!resp.ok) {
          return {
            ok: false,
            message: `${config.name} returned HTTP ${resp.status}`,
            latencyMs: Date.now() - start,
          };
        }
        return {
          ok: true,
          message: `Connected to ${config.name} (${model || config.defaultModel})`,
          latencyMs: Date.now() - start,
        };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Connection failed',
          latencyMs: Date.now() - start,
        };
      }
    },
  };
}

export const anthropicAdapter: AIProviderAdapter = {
  id: 'anthropic',
  name: 'Anthropic Claude',
  managedByServer: false,
  defaultModel: 'claude-sonnet-4-20250514',
  defaultBaseUrl: 'https://api.anthropic.com/v1',
  models: [
    { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', contextWindow: '200K', notes: 'Strong writing & document analysis' },
    { id: 'claude-3-7-sonnet-20250219', label: 'Claude 3.7 Sonnet', contextWindow: '200K' },
    { id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku', contextWindow: '200K', notes: 'Fast responses' },
  ],
  capabilities: {
    text: true,
    vision: true,
    documents: true,
    audio: false,
    video: false,
    searchGrounding: false,
    tts: false,
    imageGen: false,
  },

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const apiKey = (req.apiKey || process.env.ANTHROPIC_API_KEY || '').trim();
    if (!apiKey) {
      throw new Error('Anthropic Claude API key is not configured. Open Provider Settings to add your key.');
    }
    const baseUrl = validateExternalBaseUrl(req.baseUrl || '', this.defaultBaseUrl!);
    const warnings: string[] = [];

    if (req.enableSearchGrounding) {
      warnings.push('Anthropic Claude does not support Google Search grounding here; switch to Google Gemini for live web citations.');
    }

    const messages: Array<{ role: 'user' | 'assistant'; content: unknown }> = req.history
      .slice(-20)
      .map((m) => ({ role: m.role, content: m.content }));

    const blocks: Array<Record<string, unknown>> = [];
    for (const att of req.attachments || []) {
      if (att.extractedText) {
        blocks.push({
          type: 'text',
          text: `[Attached file: ${att.name}]\n${att.extractedText.slice(0, 28000)}`,
        });
      } else if (att.dataBase64 && att.mimeType.startsWith('image/')) {
        blocks.push({
          type: 'image',
          source: { type: 'base64', media_type: att.mimeType, data: att.dataBase64 },
        });
      } else if (att.dataBase64 && att.mimeType === 'application/pdf') {
        blocks.push({
          type: 'document',
          source: { type: 'base64', media_type: 'application/pdf', data: att.dataBase64 },
        });
      } else if (att.dataBase64) {
        warnings.push(`Claude does not natively accept ${att.mimeType} ("${att.name}"). Switch to Google Gemini for audio/video analysis.`);
      }
    }
    blocks.push({ type: 'text', text: req.prompt });
    messages.push({ role: 'user', content: blocks });

    const model = req.model || this.defaultModel;
    const resp = await fetchWithTimeout(`${baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: req.systemInstruction || undefined,
        messages,
      }),
    });

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      if (resp.status === 401 || resp.status === 403) {
        throw new Error(`Anthropic rejected the API key (${resp.status}). Please verify it in Provider Settings.`);
      }
      if (resp.status === 429) {
        throw new Error('Anthropic rate limit exceeded (429). Please retry shortly.');
      }
      throw new Error(`Anthropic error (${resp.status}): ${errBody.slice(0, 260)}`);
    }

    const data = (await resp.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = (data.content || [])
      .filter((c) => c.type === 'text' && c.text)
      .map((c) => c.text)
      .join('\n');

    return { text, provider: 'anthropic', model, sources: [], warnings };
  },

  async testConnection({ apiKey, baseUrl, model }) {
    const start = Date.now();
    const key = (apiKey || process.env.ANTHROPIC_API_KEY || '').trim();
    if (!key) {
      return { ok: false, message: 'No API key configured for Anthropic.', latencyMs: Date.now() - start };
    }
    try {
      const url = validateExternalBaseUrl(baseUrl || '', this.defaultBaseUrl!);
      const resp = await fetchWithTimeout(
        `${url}/messages`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': key,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: model || this.defaultModel,
            max_tokens: 8,
            messages: [{ role: 'user', content: 'Reply OK.' }],
          }),
        },
        15000
      );
      if (!resp.ok) {
        return { ok: false, message: `Anthropic returned HTTP ${resp.status}`, latencyMs: Date.now() - start };
      }
      return {
        ok: true,
        message: `Connected to Anthropic (${model || this.defaultModel})`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Connection failed', latencyMs: Date.now() - start };
    }
  },
};
