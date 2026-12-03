export const PROMPT_SIGNATURE = '[opencode-peer-mcp]';

export function signPrompt(prompt: string, callerSessionId?: string): string {
  const sessionId = callerSessionId?.trim();
  const marker = sessionId
    ? `${PROMPT_SIGNATURE} session=${sessionId}`
    : PROMPT_SIGNATURE;
  return `${prompt}\n\n${marker}`;
}
