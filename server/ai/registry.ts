import { geminiAdapter } from './gemini.ts';
import { anthropicAdapter, createOpenAICompatibleAdapter } from './openaiCompatible.ts';
import type { AIProviderAdapter, ProviderId } from './types.ts';

const openaiAdapter = createOpenAICompatibleAdapter({
  id: 'openai',
  name: 'OpenAI (ChatGPT)',
  defaultBaseUrl: 'https://api.openai.com/v1',
  envKeyName: 'OPENAI_API_KEY',
  defaultModel: 'gpt-4o',
  models: [
    { id: 'gpt-4o', label: 'GPT-4o', contextWindow: '128K', notes: 'Multimodal text & vision' },
    { id: 'gpt-4o-mini', label: 'GPT-4o Mini', contextWindow: '128K', notes: 'Fast, low-cost' },
    { id: 'o3-mini', label: 'o3-mini', contextWindow: '200K', notes: 'Reasoning tasks' },
  ],
  capabilities: {
    text: true,
    vision: true,
    documents: false,
    audio: false,
    video: false,
    searchGrounding: false,
    tts: false,
    imageGen: false,
  },
});

const deepseekAdapter = createOpenAICompatibleAdapter({
  id: 'deepseek',
  name: 'DeepSeek',
  defaultBaseUrl: 'https://api.deepseek.com/v1',
  envKeyName: 'DEEPSEEK_API_KEY',
  defaultModel: 'deepseek-chat',
  models: [
    { id: 'deepseek-chat', label: 'DeepSeek V3', contextWindow: '64K', notes: 'General chat & Arabic/English' },
    { id: 'deepseek-reasoner', label: 'DeepSeek R1', contextWindow: '64K', notes: 'Step-by-step reasoning' },
  ],
  capabilities: {
    text: true,
    vision: false,
    documents: false,
    audio: false,
    video: false,
    searchGrounding: false,
    tts: false,
    imageGen: false,
  },
});

const qwenAdapter = createOpenAICompatibleAdapter({
  id: 'qwen',
  name: 'Alibaba Qwen',
  defaultBaseUrl: process.env.QWEN_BASE_URL || 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
  envKeyName: 'QWEN_API_KEY',
  defaultModel: 'qwen-plus',
  models: [
    { id: 'qwen-plus', label: 'Qwen Plus', contextWindow: '131K', notes: 'Strong multilingual & Arabic support' },
    { id: 'qwen-max', label: 'Qwen Max', contextWindow: '32K', notes: 'Complex analysis' },
    { id: 'qwen-vl-plus', label: 'Qwen VL Plus', contextWindow: '32K', notes: 'Vision capable' },
  ],
  capabilities: {
    text: true,
    vision: true,
    documents: false,
    audio: false,
    video: false,
    searchGrounding: false,
    tts: false,
    imageGen: false,
  },
});

const PROVIDERS = new Map<ProviderId, AIProviderAdapter>([
  ['gemini', geminiAdapter],
  ['openai', openaiAdapter],
  ['anthropic', anthropicAdapter],
  ['deepseek', deepseekAdapter],
  ['qwen', qwenAdapter],
]);

export function getProviderAdapter(id: string): AIProviderAdapter | undefined {
  return PROVIDERS.get(id as ProviderId);
}

export function listProviderAdapters(): AIProviderAdapter[] {
  return Array.from(PROVIDERS.values());
}
