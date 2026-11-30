export interface LiveSession {
  authenticated: boolean;
  csrfToken: string;
  expiresAt: number | null;
  profile: { name: string | null; email: string | null } | null;
  writesEnabled: boolean;
  configuration: { ready: boolean; issues: string[] };
  source?: { version: string; versionCode: string; identityProvider: string };
}

export interface OperationInfo {
  id: string;
  label: string;
  family: string;
  method: string;
  path: string;
  supported: boolean;
  requiresVehicle: boolean;
  write: boolean;
  blockedReason?: string;
  parameters: { name: string; required: boolean; type: string }[];
}

export interface AuthInput {
  name: string;
  label: string;
  type: "text" | "password" | "email" | "number" | "choice" | "checkbox";
  choices?: string[];
  inputMode?: "numeric";
  autoComplete?: string;
  maxLength?: number;
}

export interface AuthChallenge {
  complete: boolean;
  stage: string | null;
  inputs: AuthInput[];
  messages: string[];
  submitLabel?: string;
  expiresAt?: number;
}
