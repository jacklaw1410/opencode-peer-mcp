export interface ServerConfig {
  id: string;
  description?: string;
  url: string;
  username?: string;
  password_env: string;
  timeout_ms?: number;
  allowlist?: string[];
}

export interface ResolvedServer {
  id: string;
  description?: string;
  url: string;
  username: string;
  password: string;
  timeoutMs: number;
  allowlist: string[];
}
