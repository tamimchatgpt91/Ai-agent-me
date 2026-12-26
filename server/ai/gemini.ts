import { GoogleGenAI } from '@google/genai';
import type { AIProviderAdapter, ChatRequest, ChatResponse, GroundingSource } from './types.ts';

// Shared server-side Gemini client using the Interactions API.
export const geminiAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for transcription and TTS models.
export const geminiAudioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export function extractGroundingSources(steps: unknown): GroundingSource[] {
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];
  if (!Array.isArray(steps)) return sources;
  for (const step of steps) {
    if (step && typeof step === 'object' && (step as { type?: string }).type === 'model_output') {
      const content = (step as { content?: unknown[] }).content;
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        if (block && typeof block === 'object' && (block as { type?: string }).type === 'text') {
          const anns = (block as { annotations?: unknown[] }).annotations;
          if (!Array.isArray(anns)) continue;
          for (const ann of anns) {
            if (
              ann &&
              typeof ann === 'object' &&
              (ann as { type?: string }).type === 'url_citation'
            ) {
              const url = String((ann as { url?: string }).url || '').trim();
              if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
              seen.add(url);
              sources.push({
                url,
                title: String((ann as { title?: string }).title || url),
              });
            }
          }
        }
      }
    }
  }
  return sources.slice(0, 15);
}

export function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return 'Google Gemini API key is invalid or missing in Settings > Secrets.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return 'Google Gemini quota or rate limit reached. Please wait a moment or check billing tier in Settings > Secrets.';
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return 'The requested Gemini model is unavailable on this endpoint.';
  }
  return raw;
}

export const geminiAdapter: AIProviderAdapter = {
  id: 'gemini',
  name: 'Google Gemini',
  managedByServer: true,
  defaultModel: 'gemini-helium',
  models: [
    { id: 'gemini-helium', label: 'Gemini Helium', contextWindow: '1M', notes: 'Fast multimodal + Google Search grounding' },
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', contextWindow: '1M', notes: 'Balanced multimodal reasoning' },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', contextWindow: '1M', notes: 'Low-latency everyday tasks' },
  ],
  capabilities: {
    text: true,
    vision: true,
    documents: true,
    audio: true,
    video: true,
    searchGrounding: true,
    tts: true,
    imageGen: false,
  },

  async chat(req: ChatRequest): Promise<ChatResponse> {
    if (!process.env.GEMINI_API_KEY) {
      throw new Error('Server GEMINI_API_KEY is not configured. Add it in Settings > Secrets.');
    }

    const allowedModels = new Set(this.models.map((m) => m.id));
    const model = allowedModels.has(req.model) ? req.model : this.defaultModel;
    const warnings: string[] = [];

    const inputBlocks: Array<Record<string, unknown>> = [];

    // Include recent conversation history as structured text turns for provider-agnostic context
    const recentHistory = req.history.slice(-20);
    if (recentHistory.length > 0) {
      const historyTranscript = recentHistory
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
        .join('\n\n');
      inputBlocks.push({
        type: 'text',
        text: `Previous conversation context:\n${historyTranscript}\n\n---\nCurrent request:`,
      });
    }

    // Attach multimodal content blocks where supported by Gemini
    for (const att of req.attachments || []) {
      if (att.extractedText) {
        inputBlocks.push({
          type: 'text',
          text: `[Attached file: ${att.name} (${att.mimeType})]\n${att.extractedText.slice(0, 30000)}`,
        });
      } else if (att.dataBase64) {
        if (att.mimeType.startsWith('image/')) {
          inputBlocks.push({
            type: 'image',
            mime_type: att.mimeType,
            data: att.dataBase64,
          });
        } else if (att.mimeType === 'application/pdf') {
          inputBlocks.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: att.dataBase64,
          });
        } else if (att.mimeType.startsWith('audio/')) {
          inputBlocks.push({
            type: 'audio',
            mime_type: att.mimeType,
            data: att.dataBase64,
          });
        } else if (att.mimeType.startsWith('video/')) {
          inputBlocks.push({
            type: 'video',
            mime_type: att.mimeType,
            data: att.dataBase64,
          });
        } else {
          warnings.push(`Attachment "${att.name}" was referenced by name because ${att.mimeType} is not a raw inline media type.`);
        }
      }
    }

    inputBlocks.push({ type: 'text', text: req.prompt });

    const tools = req.enableSearchGrounding ? [{ type: 'google_search' as const }] : undefined;

    try {
      const interaction = await geminiAi.interactions.create({
        model,
        input: inputBlocks as unknown as string,
        system_instruction: req.systemInstruction || undefined,
        tools,
        store: false,
      });

      const sources = extractGroundingSources(interaction.steps);
      return {
        text: interaction.output_text || '',
        provider: 'gemini',
        model,
        sources,
        warnings,
      };
    } catch (err) {
      throw new Error(formatGeminiError(err));
    }
  },

  async testConnection({ model }) {
    const start = Date.now();
    if (!process.env.GEMINI_API_KEY) {
      return {
        ok: false,
        message: 'Server GEMINI_API_KEY is not configured in Settings > Secrets.',
        latencyMs: Date.now() - start,
      };
    }
    try {
      const targetModel =
        model && this.models.some((m) => m.id === model) ? model : this.defaultModel;
      const interaction = await geminiAi.interactions.create({
        model: targetModel,
        input: 'Respond with OK.',
        store: false,
      });
      return {
        ok: Boolean(interaction.output_text),
        message: `Connected to ${targetModel}`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        message: formatGeminiError(err),
        latencyMs: Date.now() - start,
      };
    }
  },
};

export interface OcrStructuredBlock {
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

export interface OcrExtractionResult {
  title: string;
  detectedLanguage: 'ar' | 'en' | 'mixed';
  direction: 'rtl' | 'ltr';
  plainText: string;
  fidelityNotes: string;
  blocks: OcrStructuredBlock[];
}

export async function runGeminiOcr(params: {
  base64: string;
  mimeType: string;
  fileName: string;
  hintLanguage?: 'auto' | 'ar' | 'en' | 'mixed';
}): Promise<OcrExtractionResult> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Server GEMINI_API_KEY is not configured. Add it in Settings > Secrets.');
  }

  const inputType = params.mimeType === 'application/pdf' ? 'document' : 'image';
  const prompt = [
    `Analyze this ${inputType} carefully (${params.fileName}) and perform high-accuracy bilingual OCR.`,
    'Extract ALL readable text in exact reading order, supporting Arabic (RTL), English (LTR), mixed documents, headings, paragraphs, numbers, mathematical expressions, lists, and tables.',
    params.hintLanguage && params.hintLanguage !== 'auto'
      ? `Language hint: ${params.hintLanguage}.`
      : 'Detect whether the document is primarily Arabic (ar), English (en), or mixed (mixed).',
    'Preserve table rows and columns accurately. Note any visual elements that cannot be reconstructed literally (like logos, stamps, or complex vector backgrounds) inside fidelityNotes.',
    'Return ONLY JSON matching the provided schema.',
  ].join(' ');

  try {
    const interaction = await geminiAi.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: inputType,
          mime_type: params.mimeType,
          data: params.base64,
        },
        {
          type: 'text',
          text: prompt,
        },
      ] as unknown as string,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            detectedLanguage: { type: 'string', enum: ['ar', 'en', 'mixed'] },
            direction: { type: 'string', enum: ['rtl', 'ltr'] },
            fidelityNotes: { type: 'string' },
            blocks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  type: { type: 'string', enum: ['heading', 'paragraph', 'table', 'list', 'formula'] },
                  level: { type: 'number' },
                  direction: { type: 'string', enum: ['rtl', 'ltr'] },
                  alignment: { type: 'string', enum: ['left', 'center', 'right', 'justify'] },
                  color: { type: 'string' },
                  fontSize: { type: 'number' },
                  bold: { type: 'boolean' },
                  italic: { type: 'boolean' },
                  text: { type: 'string' },
                  rows: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        isHeader: { type: 'boolean' },
                        cells: { type: 'array', items: { type: 'string' } },
                      },
                      required: ['cells'],
                    },
                  },
                },
                required: ['type', 'direction', 'alignment', 'text'],
              },
            },
          },
          required: ['title', 'detectedLanguage', 'direction', 'blocks'],
        },
      },
    });

    const rawJson = (interaction.output_text || '{}').trim();
    const parsed = JSON.parse(rawJson) as {
      title?: string;
      detectedLanguage?: 'ar' | 'en' | 'mixed';
      direction?: 'rtl' | 'ltr';
      fidelityNotes?: string;
      blocks?: Array<Partial<OcrStructuredBlock>>;
    };

    const blocks: OcrStructuredBlock[] = (parsed.blocks || []).slice(0, 120).map((b, idx) => ({
      order: idx,
      type: (['heading', 'paragraph', 'table', 'list', 'formula'].includes(b.type || '')
        ? b.type
        : 'paragraph') as OcrStructuredBlock['type'],
      level: typeof b.level === 'number' ? Math.max(1, Math.min(6, Math.round(b.level))) : 2,
      direction: b.direction === 'rtl' ? 'rtl' : 'ltr',
      alignment: (['left', 'center', 'right', 'justify'].includes(b.alignment || '')
        ? b.alignment
        : b.direction === 'rtl'
          ? 'right'
          : 'left') as OcrStructuredBlock['alignment'],
      color: typeof b.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(b.color) ? b.color : '#0f172a',
      fontSize: typeof b.fontSize === 'number' ? Math.max(9, Math.min(48, Math.round(b.fontSize))) : b.type === 'heading' ? 18 : 11,
      bold: Boolean(b.bold || b.type === 'heading'),
      italic: Boolean(b.italic),
      text: String(b.text || ''),
      rows: Array.isArray(b.rows)
        ? b.rows.slice(0, 100).map((r) => ({
            isHeader: Boolean(r.isHeader),
            cells: Array.isArray(r.cells) ? r.cells.slice(0, 20).map((c) => String(c ?? '')) : [],
          }))
        : undefined,
    }));

    const plainTextParts: string[] = [];
    for (const block of blocks) {
      if (block.type === 'table' && block.rows?.length) {
        plainTextParts.push(
          block.rows.map((r) => r.cells.join('\t')).join('\n')
        );
      } else if (block.text.trim()) {
        plainTextParts.push(block.text.trim());
      }
    }

    return {
      title: String(parsed.title || params.fileName).slice(0, 160),
      detectedLanguage:
        parsed.detectedLanguage === 'ar' || parsed.detectedLanguage === 'mixed'
          ? parsed.detectedLanguage
          : 'en',
      direction: parsed.direction === 'rtl' ? 'rtl' : 'ltr',
      plainText: plainTextParts.join('\n\n'),
      fidelityNotes: String(
        parsed.fidelityNotes ||
          'Text, headings, reading direction, and tables extracted. Complex vector logos, stamps, or handwritten signatures may require review before final export.'
      ).slice(0, 1400),
      blocks,
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export async function runGeminiTranscribe(params: {
  base64: string;
  mimeType: string;
  language?: string;
}): Promise<string> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Server GEMINI_API_KEY is not configured. Add it in Settings > Secrets.');
  }
  const normalizedMime = params.mimeType === 'audio/mpeg' ? 'audio/mp3' : params.mimeType;
  try {
    const interaction = await geminiAudioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: params.base64,
          mime_type: normalizedMime,
        },
        {
          type: 'text',
          text:
            params.language && params.language !== 'auto'
              ? `Transcribe this audio accurately in ${params.language}. Preserve paragraph breaks and punctuation.`
              : 'Transcribe this audio accurately in its original spoken language (Arabic and/or English). Preserve punctuation and paragraph breaks.',
        },
      ] as unknown as string,
      store: false,
    });
    return interaction.output_text || '';
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export async function runGeminiTts(params: {
  text: string;
  language: 'ar' | 'en';
  voice?: string;
}): Promise<{ wavBase64: string; mimeType: string }> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Server GEMINI_API_KEY is not configured. Add it in Settings > Secrets.');
  }
  const allowedVoices = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
  const voice = params.voice && allowedVoices.has(params.voice) ? params.voice : 'Kore';
  const languageCode = params.language === 'ar' ? 'ar-XA' : 'en-US';
  try {
    const interaction = await geminiAudioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: params.text.slice(0, 2500),
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Clear, natural, well-paced professional narrator',
            },
          ],
        },
      ] as unknown as string,
      response_format: { type: 'audio' } as unknown as { type: 'text' },
      generation_config: {
        speech_config: [
          {
            language: languageCode,
            voice,
          },
        ],
      } as unknown as Record<string, unknown>,
      store: false,
    });
    const audio = interaction.output_audio;
    if (!audio?.data) {
      throw new Error('No audio returned by TTS model.');
    }
    return {
      wavBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}
