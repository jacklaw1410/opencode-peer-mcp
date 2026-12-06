export interface PermissionInput {
  globalEnabled: boolean;
  allowlisted: boolean;
}

export interface PermissionResult {
  allowed: boolean;
  decision: string;
}

export function evaluatePermission(input: PermissionInput): PermissionResult {
  if (!input.globalEnabled) {
    return { allowed: false, decision: 'writes disabled' };
  }
  if (input.allowlisted) {
    return { allowed: true, decision: 'allowed' };
  }
  return { allowed: false, decision: 'session not allowlisted' };
}
