export type AuthMode = 'basic' | 'none';

export interface ServerConfig {
  id: string;
  description?: string;
  url: string;
  username?: string;
  password_env?: string;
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
      auth: 'none';
      timeoutMs: number;
      allowlist: string[];
    };
