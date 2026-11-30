export type AuthMode = 'basic' | 'bearer' | 'none';

export interface ServerConfig {
  id: string;
  description?: string;
  url: string;
  username?: string;
  password_env?: string;
  token_env?: string;
  auth: AuthMode;
  timeout_ms?: number;
  allowlist?: string[];
}

export type ResolvedServer =
  | {
      id: string;
      description?: string;
      url: string;
      auth: 'basic';
      username: string;
      password: string;
      timeoutMs: number;
      allowlist: string[];
    }
  | {
      id: string;
      description?: string;
      url: string;
      auth: 'bearer';
      token: string;
      timeoutMs: number;
      allowlist: string[];
    }
  | {
      id: string;
      description?: string;
      url: string;
      auth: 'none';
      timeoutMs: number;
      allowlist: string[];
    };
