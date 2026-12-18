// The paid AI chat is OFF by default, so nothing here costs money.
// Chat and "what do you mean?" work with free rules and the free in-browser Hugging Face helper.
// To switch the optional AI on later, deploy the opportunity-chat function with a key and set VITE_AI_CHAT=on
// (Render > Environment). If the AI is on but fails or runs out, everything falls back to the free version.
export const AI_CHAT_ON = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_AI_CHAT === 'on';
