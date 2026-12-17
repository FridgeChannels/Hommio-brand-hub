export const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
export const OPENROUTER_TRANSCRIBE_URL = "https://openrouter.ai/api/v1/audio/transcriptions";
export const OPENROUTER_CHAT_MODEL = "openai/gpt-oss-20b" as const;
export const OPENROUTER_TRANSCRIBE_MODEL = "openai/whisper-large-v3" as const;

export function openRouterApiKey() {
  return process.env.OPENROUTER_API_KEY?.trim() ?? "";
}
