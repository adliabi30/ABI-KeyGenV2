import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

dotenv.config();

type KeyEnvironment = 'live' | 'test';
type ApiScope =
  | 'read:projects'
  | 'write:projects'
  | 'read:billing'
  | 'webhooks:manage'
  | 'keys:verify'
  | 'admin:keys';

interface VerifierKeyRecord {
  id: string;
  name: string;
  environment: KeyEnvironment;
  prefix: string;
  lastFour: string;
  keyHash: string;
  scopes: ApiScope[];
  rateLimitPerMin: number;
  ipAllowlist: string[];
  expiresAt: string | null;
  revokedAt: string | null;
  requestCount: number;
}

const ALLOWED_SCOPES: ReadonlySet<ApiScope> = new Set([
  'read:projects',
  'write:projects',
  'read:billing',
  'webhooks:manage',
  'keys:verify',
  'admin:keys',
]);

const ALLOWED_ADMIN_EMAILS = new Set(['adliabi30@gmail.com']);
const EXTRA_ADMINS = (process.env.ALLOWED_ADMIN_EMAILS || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);
for (const email of EXTRA_ADMINS) {
  ALLOWED_ADMIN_EMAILS.add(email);
}

function loadFirebaseProjectId(): string | undefined {
  if (process.env.FIREBASE_PROJECT_ID) {
    return process.env.FIREBASE_PROJECT_ID;
  }
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) return undefined;
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    return parsed.projectId && parsed.projectId !== 'remixed-project-id'
      ? parsed.projectId
      : undefined;
  } catch {
    return undefined;
  }
}

const firebaseProjectId = loadFirebaseProjectId();
const adminApp = firebaseProjectId
  ? getApps().length > 0
    ? getApp()
    : initializeApp({ projectId: firebaseProjectId })
  : null;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const INDEX_PATH = path.resolve(DATA_DIR, 'verifier-index.json');

if (!INDEX_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid verifier index path configuration');
}

const rateLimitWindows = new Map<string, number[]>();

function loadVerifierIndex(): VerifierKeyRecord[] {
  if (!fs.existsSync(INDEX_PATH)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8')) as VerifierKeyRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

let verifierIndex: VerifierKeyRecord[] = loadVerifierIndex();

function persistVerifierIndex(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(INDEX_PATH, JSON.stringify(verifierIndex, null, 2), 'utf8');
}

function hashSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret, 'utf8').digest('hex');
}

function validateIpOrCidr(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return false;
  const ipv4Cidr =
    /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}(\/(3[0-2]|[12]?\d))?$/;
  const ipv6Simple = /^[0-9a-fA-F:]+(\/(12[0-8]|1[01]\d|\d?\d))?$/;
  return ipv4Cidr.test(trimmed) || (trimmed.includes(':') && ipv6Simple.test(trimmed));
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    result = (result << 8) | num;
  }
  return result >>> 0;
}

function isIpAllowed(clientIp: string, allowlist: string[]): boolean {
  if (allowlist.length === 0) return true;
  const normalizedIp = clientIp.replace(/^::ffff:/, '').trim();

  for (const entry of allowlist) {
    const rule = entry.trim();
    if (rule === normalizedIp) return true;
    if (rule.includes('/') && !rule.includes(':')) {
      const [baseIp, prefixStr] = rule.split('/');
      const prefix = Number(prefixStr);
      const clientInt = ipv4ToInt(normalizedIp);
      const baseInt = ipv4ToInt(baseIp);
      if (clientInt !== null && baseInt !== null && Number.isInteger(prefix) && prefix >= 0 && prefix <= 32) {
        const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
        if ((clientInt & mask) === (baseInt & mask)) {
          return true;
        }
      }
    }
  }
  return false;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || '127.0.0.1';
}

function checkRateLimit(
  keyId: string,
  limitPerMin: number
): { allowed: boolean; remaining: number; resetSeconds: number } {
  const now = Date.now();
  const windowStart = now - 60_000;
  const timestamps = (rateLimitWindows.get(keyId) || []).filter((ts) => ts > windowStart);

  if (timestamps.length >= limitPerMin) {
    const oldest = timestamps[0];
    const resetSeconds = Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));
    rateLimitWindows.set(keyId, timestamps);
    return { allowed: false, remaining: 0, resetSeconds };
  }

  timestamps.push(now);
  rateLimitWindows.set(keyId, timestamps);
  const oldest = timestamps[0];
  const resetSeconds = Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));
  return {
    allowed: true,
    remaining: Math.max(0, limitPerMin - timestamps.length),
    resetSeconds,
  };
}

function sanitizeSyncRecords(raw: unknown): VerifierKeyRecord[] | null {
  if (!Array.isArray(raw) || raw.length > 200) return null;
  const cleaned: VerifierKeyRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.id !== 'string' ||
      typeof obj.name !== 'string' ||
      (obj.environment !== 'live' && obj.environment !== 'test') ||
      typeof obj.prefix !== 'string' ||
      typeof obj.lastFour !== 'string' ||
      typeof obj.keyHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(obj.keyHash) ||
      !Array.isArray(obj.scopes) ||
      typeof obj.rateLimitPerMin !== 'number' ||
      !Array.isArray(obj.ipAllowlist)
    ) {
      return null;
    }

    const scopes = obj.scopes.filter(
      (s): s is ApiScope => typeof s === 'string' && ALLOWED_SCOPES.has(s as ApiScope)
    );
    const ipAllowlist = obj.ipAllowlist.filter(
      (ip): ip is string => typeof ip === 'string' && validateIpOrCidr(ip)
    );

    cleaned.push({
      id: obj.id,
      name: obj.name.slice(0, 80),
      environment: obj.environment,
      prefix: obj.prefix.slice(0, 24),
      lastFour: obj.lastFour.slice(0, 4),
      keyHash: obj.keyHash,
      scopes,
      rateLimitPerMin: Math.min(100000, Math.max(10, Math.floor(obj.rateLimitPerMin))),
      ipAllowlist,
      expiresAt: typeof obj.expiresAt === 'string' ? obj.expiresAt : null,
      revokedAt: typeof obj.revokedAt === 'string' ? obj.revokedAt : null,
      requestCount: typeof obj.requestCount === 'number' ? obj.requestCount : 0,
    });
  }
  return cleaned;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '128kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      mode: process.env.NODE_ENV || 'development',
      indexedKeys: verifierIndex.length,
    });
  });

  app.post('/api/keys/sync', async (req: Request, res: Response) => {
    if (!adminApp) {
      res.status(503).json({ error: 'Firebase project configuration is not initialized.' });
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }

    const idToken = authHeader.slice(7).trim();
    try {
      const decoded = await getAuth(adminApp).verifyIdToken(idToken);
      const email = (decoded.email || '').toLowerCase();
      if (!decoded.email_verified || !ALLOWED_ADMIN_EMAILS.has(email)) {
        res.status(403).json({ error: 'Your Google account is not authorized for this workspace.' });
        return;
      }
    } catch {
      res.status(401).json({ error: 'Invalid or expired Firebase authentication token.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const sanitized = sanitizeSyncRecords(body.keys);
    if (!sanitized) {
      res.status(400).json({ error: 'Invalid key verification index payload.' });
      return;
    }

    verifierIndex = sanitized;
    persistVerifierIndex();
    res.json({ synced: verifierIndex.length });
  });

  app.post('/api/v1/verify', (req: Request, res: Response) => {
    const start = performance.now();
    const authHeader = req.headers.authorization;
    const body = (req.body || {}) as Record<string, unknown>;
    const requiredScope = typeof body.requiredScope === 'string' ? body.requiredScope.trim() : '';
    const simulatedIpRaw = typeof body.simulatedIp === 'string' ? body.simulatedIp.trim() : '';
    const callerIp = simulatedIpRaw && validateIpOrCidr(simulatedIpRaw) ? simulatedIpRaw : getClientIp(req);

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      res.status(401).json({
        valid: false,
        code: 'missing_bearer_token',
        error: 'Provide an Authorization: Bearer <api_key> header.',
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token || token.length > 256) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      res.status(401).json({
        valid: false,
        code: 'malformed_token',
        error: 'API key format is invalid.',
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    const candidateBuf = Buffer.from(hashSecret(token), 'hex');
    let matched: VerifierKeyRecord | undefined;

    for (const candidate of verifierIndex) {
      const storedBuf = Buffer.from(candidate.keyHash, 'hex');
      if (storedBuf.length === candidateBuf.length && crypto.timingSafeEqual(storedBuf, candidateBuf)) {
        matched = candidate;
      }
    }

    if (!matched) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      res.status(401).json({
        valid: false,
        code: 'invalid_key',
        error: 'API key is invalid or does not exist.',
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    if (matched.revokedAt) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      res.status(401).json({
        valid: false,
        code: 'key_revoked',
        keyId: matched.id,
        name: matched.name,
        error: 'This API key has been revoked.',
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    if (matched.expiresAt && new Date(matched.expiresAt).getTime() <= Date.now()) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      res.status(401).json({
        valid: false,
        code: 'key_expired',
        keyId: matched.id,
        name: matched.name,
        error: 'This API key has expired.',
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    if (!isIpAllowed(callerIp, matched.ipAllowlist)) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      res.status(403).json({
        valid: false,
        code: 'ip_not_allowed',
        keyId: matched.id,
        name: matched.name,
        error: `IP address ${callerIp} is not permitted by this key's allowlist.`,
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    if (
      requiredScope &&
      ALLOWED_SCOPES.has(requiredScope as ApiScope) &&
      !matched.scopes.includes(requiredScope as ApiScope) &&
      !matched.scopes.includes('admin:keys')
    ) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      res.status(403).json({
        valid: false,
        code: 'insufficient_scope',
        keyId: matched.id,
        name: matched.name,
        error: `Key lacks required scope "${requiredScope}".`,
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    const rate = checkRateLimit(matched.id, matched.rateLimitPerMin);
    if (!rate.allowed) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      res.status(429).json({
        valid: false,
        code: 'rate_limit_exceeded',
        keyId: matched.id,
        name: matched.name,
        error: `Rate limit of ${matched.rateLimitPerMin} requests/min exceeded.`,
        rateLimit: {
          limit: matched.rateLimitPerMin,
          remaining: 0,
          resetSeconds: rate.resetSeconds,
        },
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    const verifiedAt = new Date().toISOString();
    matched.requestCount += 1;
    persistVerifierIndex();

    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    res.json({
      valid: true,
      keyId: matched.id,
      name: matched.name,
      environment: matched.environment,
      scopes: matched.scopes,
      rateLimit: {
        limit: matched.rateLimitPerMin,
        remaining: rate.remaining,
        resetSeconds: rate.resetSeconds,
      },
      latencyMs,
      verifiedAt,
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`ABI-KeyGen server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ABI-KeyGen server:', err);
  process.exit(1);
});
