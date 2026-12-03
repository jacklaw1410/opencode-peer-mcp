import { describe, expect, it } from 'bun:test';
import { signPrompt } from '../src/signature.js';

describe('signPrompt', () => {
  it('appends the marker without a caller session id', () => {
    expect(signPrompt('hello')).toBe('hello\n\n[opencode-peer-mcp]');
  });

  it('appends the marker with a caller session id', () => {
    expect(signPrompt('hello', 'ses_caller')).toBe(
      'hello\n\n[opencode-peer-mcp] session=ses_caller',
    );
  });

  it('keeps the prompt text unchanged apart from the suffix', () => {
    const prompt = 'line one\nline two\n';
    expect(signPrompt(prompt, 'ses_caller')).toBe(
      `${prompt}\n\n[opencode-peer-mcp] session=ses_caller`,
    );
  });

  it('falls back to the marker when the session id is blank', () => {
    expect(signPrompt('hello', '   ')).toBe('hello\n\n[opencode-peer-mcp]');
  });
});
