export type KeyEnvironment = 'live' | 'test';

export type KeyStatus = 'active' | 'expiring_soon' | 'expired' | 'revoked';

export type ApiScope =
  | 'read:projects'
  | 'write:projects'
  | 'read:billing'
  | 'webhooks:manage'
  | 'keys:verify'
  | 'admin:keys';

export interface ScopeDefinition {
  id: ApiScope;
  label: string;
  description: string;
  risk: 'Standard' | 'Elevated' | 'Critical';
  endpoints: string[];
}

export const API_SCOPES: ScopeDefinition[] = [
  {
    id: 'read:projects',
    label: 'Read Projects',
    description: 'Read project metadata, environment configs, and deployment status.',
    risk: 'Standard',
    endpoints: ['GET /v1/projects', 'GET /v1/projects/:id'],
  },
  {
    id: 'write:projects',
    label: 'Write Projects',
    description: 'Create new project resources, update settings, and trigger builds.',
    risk: 'Elevated',
    endpoints: ['POST /v1/projects', 'PATCH /v1/projects/:id'],
  },
  {
    id: 'read:billing',
    label: 'Read Billing',
    description: 'View current subscription tier, metered usage, and invoice history.',
    risk: 'Standard',
    endpoints: ['GET /v1/billing/usage', 'GET /v1/billing/invoices'],
  },
  {
    id: 'webhooks:manage',
    label: 'Manage Webhooks',
    description: 'Register, rotate signing secrets, and delete outbound webhook targets.',
    risk: 'Elevated',
    endpoints: ['POST /v1/webhooks', 'DELETE /v1/webhooks/:id'],
  },
  {
    id: 'keys:verify',
    label: 'Verify Tokens',
    description: 'Introspect issued API credentials and check rate-limit quotas.',
    risk: 'Standard',
    endpoints: ['POST /api/v1/verify'],
  },
  {
    id: 'admin:keys',
    label: 'Administer Keys',
    description: 'Full access across all workspace scopes and credential lifecycle operations.',
    risk: 'Critical',
    endpoints: ['ALL /v1/*'],
  },
];

export interface ApiKeyRecord {
  id: string;
  name: string;
  description: string;
  environment: KeyEnvironment;
  prefix: string;
  lastFour: string;
  scopes: ApiScope[];
  rateLimitPerMin: number;
  ipAllowlist: string[];
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  rotatedAt: string | null;
  revokedAt: string | null;
  rotationCount: number;
  requestCount: number;
  status: KeyStatus;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  event:
    | 'key.created'
    | 'key.updated'
    | 'key.rotated'
    | 'key.revoked'
    | 'key.deleted'
    | 'auth.verified'
    | 'auth.rejected';
  keyId: string | null;
  keyName: string;
  keyPrefix: string;
  actor: string;
  outcome: 'success' | 'denied';
  statusCode: number;
  detail: string;
  ipAddress: string;
}

export interface CreateKeyInput {
  name: string;
  description: string;
  environment: KeyEnvironment;
  expiresInDays: number | null;
  scopes: ApiScope[];
  rateLimitPerMin: number;
  ipAllowlist: string[];
}

export interface VerifyKeyResult {
  valid: boolean;
  statusCode: number;
  latencyMs: number;
  error?: string;
  code?: string;
  keyId?: string;
  name?: string;
  environment?: KeyEnvironment;
  scopes?: ApiScope[];
  rateLimit?: {
    limit: number;
    remaining: number;
    resetSeconds: number;
  };
  verifiedAt: string;
}
