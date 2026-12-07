import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Eye,
  HardDrive,
  History,
  KeyRound,
  LogOut,
  Menu,
  Plus,
  RotateCcw,
  ShieldCheck,
  Terminal,
  User as UserIcon,
  X,
} from 'lucide-react';
import defaultAvatar from './assets/images/avatar_developer_owner_1796605542334.jpg';
import { AdminAuthGate } from './components/AdminAuthGate';
import { AuditLogView } from './components/AuditLogView';
import { CreateKeyModal } from './components/CreateKeyModal';
import { GoogleDriveView } from './components/GoogleDriveView';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { KeyInspectorDrawer } from './components/KeyInspectorDrawer';
import { KeysTableView } from './components/KeysTableView';
import { ScopesReferenceView } from './components/ScopesReferenceView';
import { UserQuickStartStrip } from './components/UserQuickStartStrip';
import { VerifyPlaygroundView } from './components/VerifyPlaygroundView';
import { testFirestoreConnection } from './lib/firebase';
import {
  checkIsAuthorizedAdmin,
  getFirebaseIdToken,
  googleAdminSignIn,
  logout,
  subscribeAuthSession,
} from './lib/googleAuth';
import {
  USER_ALLOWED_SCOPES,
  USER_MAX_RATE_LIMIT,
  createPreviewKey,
  generatePreviewKeyMaterial,
  loadUserPortalState,
  resetUserPortalState,
  saveUserPortalState,
  verifyPreviewToken,
} from './lib/previewSandbox';
import {
  computeKeyStatus,
  createFirestoreKey,
  deleteFirestoreKey,
  loadVaultAuditLogs,
  loadVaultKeys,
  recordVerificationTelemetry,
  revokeFirestoreKey,
  rotateFirestoreKey,
  syncVerifierIndexWithServer,
  toVerifierRecord,
  updateFirestoreKeyPolicy,
  validateIpOrCidr,
  type FirestoreApiKeyDoc,
} from './lib/vaultFirestore';
import type {
  ApiKeyRecord,
  ApiScope,
  AuditLogEntry,
  CreateKeyInput,
  KeyEnvironment,
  KeyStatus,
  VerifyKeyResult,
} from './types/apiKeys';

type PortalMode = 'user' | 'admin';
type WorkspaceTab = 'keys' | 'verify' | 'audit' | 'scopes' | 'drive';

const USER_NAV_ITEMS: Array<{ id: WorkspaceTab; label: string; icon: typeof KeyRound }> = [
  { id: 'keys', label: 'API Keys Saya', icon: KeyRound },
  { id: 'verify', label: 'Test & Verify', icon: Terminal },
  { id: 'audit', label: 'Aktivitas Saya', icon: History },
  { id: 'scopes', label: 'Access Scopes', icon: ShieldCheck },
];

const ADMIN_NAV_ITEMS: Array<{ id: WorkspaceTab; label: string; icon: typeof KeyRound }> = [
  { id: 'keys', label: 'API Keys Vault', icon: KeyRound },
  { id: 'verify', label: 'Test & Verify', icon: Terminal },
  { id: 'audit', label: 'Audit Log', icon: History },
  { id: 'scopes', label: 'Access Scopes', icon: ShieldCheck },
  { id: 'drive', label: 'Google Drive', icon: HardDrive },
];

function detectInitialPortalMode(): PortalMode {
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) {
    return 'admin';
  }
  return 'user';
}

function toPublicApiKey(docData: FirestoreApiKeyDoc): ApiKeyRecord {
  return {
    id: docData.id,
    name: docData.name,
    description: docData.description,
    environment: docData.environment,
    prefix: docData.prefix,
    lastFour: docData.lastFour,
    scopes: docData.scopes,
    rateLimitPerMin: docData.rateLimitPerMin,
    ipAllowlist: docData.ipAllowlist,
    createdAt: docData.createdAt,
    expiresAt: docData.expiresAt,
    lastUsedAt: docData.lastUsedAt,
    rotatedAt: docData.rotatedAt,
    revokedAt: docData.revokedAt,
    rotationCount: docData.rotationCount,
    requestCount: docData.requestCount,
    status: computeKeyStatus(docData),
  };
}

function createUserAuditId(): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  return `user_evt_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export default function App() {
  const [portalMode, setPortalMode] = useState<PortalMode>(detectInitialPortalMode);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('keys');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAuthorizedAdmin, setIsAuthorizedAdmin] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // User Dashboard state (isolated self-service vault persisted in localStorage)
  const [initialUserSnapshot] = useState(() => loadUserPortalState(null));
  const [userKeys, setUserKeys] = useState<ApiKeyRecord[]>(initialUserSnapshot.keys);
  const [userLogs, setUserLogs] = useState<AuditLogEntry[]>(initialUserSnapshot.logs);
  const [userHashes, setUserHashes] = useState<Record<string, string>>(initialUserSnapshot.hashes);

  // Admin Dashboard state (Firebase Firestore vault, populated ONLY for verified Admin)
  const [adminRawDocs, setAdminRawDocs] = useState<FirestoreApiKeyDoc[]>([]);
  const [adminKeys, setAdminKeys] = useState<ApiKeyRecord[]>([]);
  const [adminLogs, setAdminLogs] = useState<AuditLogEntry[]>([]);
  const [loadingAdminKeys, setLoadingAdminKeys] = useState(false);
  const [loadingAdminLogs, setLoadingAdminLogs] = useState(false);
  const [adminFetchError, setAdminFetchError] = useState<string | null>(null);

  // Filter states (shared view filters reset cleanly or persisted in session)
  const [searchQuery, setSearchQuery] = useState('');
  const [envFilter, setEnvFilter] = useState<'all' | KeyEnvironment>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | KeyStatus>('all');

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [revealedKey, setRevealedKey] = useState<{
    key: ApiKeyRecord;
    rawSecret: string;
    mode: 'created' | 'rotated';
  } | null>(null);

  const [selectedKeyId, setSelectedKeyId] = useState<string | null>(null);
  const [playgroundToken, setPlaygroundToken] = useState('');
  const [avatarFailed, setAvatarFailed] = useState(false);

  const isAdminAuthenticated = Boolean(user && isAuthorizedAdmin);
  const isAdminUnlocked = portalMode === 'admin' && isAdminAuthenticated;

  const switchPortalMode = useCallback((nextMode: PortalMode) => {
    setPortalMode(nextMode);
    setSelectedKeyId(null);
    setCreateModalOpen(false);
    setRevealedKey(null);
    setMobileMenuOpen(false);
    setSearchQuery('');
    setEnvFilter('all');
    setStatusFilter('all');
    setActiveTab((prev) => (nextMode === 'user' && prev === 'drive' ? 'keys' : prev));

    if (typeof window !== 'undefined') {
      const targetPath = nextMode === 'admin' ? '/admin' : '/user';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ portalMode: nextMode }, '', targetPath);
      }
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      const next = detectInitialPortalMode();
      setPortalMode(next);
      setSelectedKeyId(null);
      setActiveTab((prev) => (next === 'user' && prev === 'drive' ? 'keys' : prev));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Persist User Dashboard state per user UID / guest
  useEffect(() => {
    saveUserPortalState(
      { keys: userKeys, logs: userLogs, hashes: userHashes },
      user?.uid || null
    );
  }, [userKeys, userLogs, userHashes, user?.uid]);

  const clearAdminVaultState = useCallback(() => {
    setAdminRawDocs([]);
    setAdminKeys([]);
    setAdminLogs([]);
    setLoadingAdminKeys(false);
    setLoadingAdminLogs(false);
    setAdminFetchError(null);
  }, []);

  useEffect(() => {
    void testFirestoreConnection();
    const unsubscribe = subscribeAuthSession((nextUser) => {
      void (async () => {
        setUser(nextUser);
        const userSnapshot = loadUserPortalState(nextUser?.uid || null);
        setUserKeys(userSnapshot.keys);
        setUserLogs(userSnapshot.logs);
        setUserHashes(userSnapshot.hashes);

        if (nextUser) {
          const authorized = await checkIsAuthorizedAdmin(nextUser);
          setIsAuthorizedAdmin(authorized);
          if (!authorized) {
            clearAdminVaultState();
          }
        } else {
          setIsAuthorizedAdmin(false);
          clearAdminVaultState();
        }
        setAuthReady(true);
      })();
    });
    return () => unsubscribe();
  }, [clearAdminVaultState]);

  const syncServerIndex = useCallback(async (docsToSync: FirestoreApiKeyDoc[]) => {
    const idToken = await getFirebaseIdToken();
    if (!idToken) return;
    await syncVerifierIndexWithServer(idToken, docsToSync.map(toVerifierRecord));
  }, []);

  const fetchAdminKeys = useCallback(async () => {
    if (!user || !isAuthorizedAdmin) return;
    setLoadingAdminKeys(true);
    setAdminFetchError(null);
    try {
      const { rawDocs, publicKeys, verifierKeys } = await loadVaultKeys(user.uid);
      setAdminRawDocs(rawDocs);
      setAdminKeys(publicKeys);
      const idToken = await getFirebaseIdToken();
      if (idToken) {
        await syncVerifierIndexWithServer(idToken, verifierKeys);
      }
    } catch (err) {
      setAdminFetchError(
        err instanceof Error ? err.message : 'Unable to load API keys from Firestore.'
      );
    } finally {
      setLoadingAdminKeys(false);
    }
  }, [user, isAuthorizedAdmin]);

  const fetchAdminAuditLogs = useCallback(async () => {
    if (!user || !isAuthorizedAdmin) return;
    setLoadingAdminLogs(true);
    try {
      const loadedLogs = await loadVaultAuditLogs(user.uid);
      setAdminLogs(loadedLogs);
    } catch (err) {
      setAdminFetchError(err instanceof Error ? err.message : 'Unable to load audit logs.');
    } finally {
      setLoadingAdminLogs(false);
    }
  }, [user, isAuthorizedAdmin]);

  useEffect(() => {
    if (authReady && user && isAuthorizedAdmin) {
      void fetchAdminKeys();
      void fetchAdminAuditLogs();
    }
  }, [authReady, user, isAuthorizedAdmin, fetchAdminKeys, fetchAdminAuditLogs]);

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const signedInUser = await googleAdminSignIn();
      const authorized = await checkIsAuthorizedAdmin(signedInUser);
      setUser(signedInUser);
      setIsAuthorizedAdmin(authorized);
      if (!authorized) {
        clearAdminVaultState();
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setUser(null);
    setIsAuthorizedAdmin(false);
    setAuthError(null);
    setSelectedKeyId(null);
    setPlaygroundToken('');
    clearAdminVaultState();
    const guestSnapshot = loadUserPortalState(null);
    setUserKeys(guestSnapshot.keys);
    setUserLogs(guestSnapshot.logs);
    setUserHashes(guestSnapshot.hashes);
  };

  const handleResetUserSandbox = () => {
    const fresh = resetUserPortalState(user?.uid || null);
    setUserKeys(fresh.keys);
    setUserLogs(fresh.logs);
    setUserHashes(fresh.hashes);
    setSelectedKeyId(null);
    setPlaygroundToken('');
  };

  // Unified CRUD handlers routing cleanly to User Vault vs Admin Firestore Vault
  const handleCreateKey = async (input: CreateKeyInput) => {
    if (portalMode === 'user') {
      const sanitizedScopes = input.scopes.filter((s) => USER_ALLOWED_SCOPES.includes(s));
      if (sanitizedScopes.length === 0) {
        throw new Error('Pilih minimal satu scope yang tersedia untuk User.');
      }
      const boundedRate = Math.min(Math.max(10, input.rateLimitPerMin), USER_MAX_RATE_LIMIT);
      const { key, rawSecret, keyHash, auditEntry } = await createPreviewKey({
        ...input,
        scopes: sanitizedScopes,
        rateLimitPerMin: boundedRate,
      });
      const userAuditEntry: AuditLogEntry = {
        ...auditEntry,
        actor: user?.email || 'user-portal',
        ipAddress: 'browser-client',
      };
      setUserHashes((prev) => ({ ...prev, [key.id]: keyHash }));
      setUserKeys((prev) => [key, ...prev]);
      setUserLogs((prev) => [userAuditEntry, ...prev]);
      setRevealedKey({ key, rawSecret, mode: 'created' });
      return;
    }

    if (!isAdminAuthenticated || !user) {
      throw new Error('Admin authentication is required to issue Firestore vault keys.');
    }

    const actorEmail = user.email || user.uid;
    const { key, verifierRecord, rawSecret, auditEntry } = await createFirestoreKey(
      user.uid,
      actorEmail,
      input
    );

    const newDoc: FirestoreApiKeyDoc = {
      ...verifierRecord,
      description: key.description,
      createdAt: key.createdAt,
      lastUsedAt: null,
      rotatedAt: null,
      rotationCount: 0,
      ownerUid: user.uid,
    };

    const nextDocs = [newDoc, ...adminRawDocs];
    setAdminRawDocs(nextDocs);
    setAdminKeys(nextDocs.map(toPublicApiKey));
    setAdminLogs((prev) => [auditEntry, ...prev]);
    await syncServerIndex(nextDocs);

    setRevealedKey({ key, rawSecret, mode: 'created' });
  };

  const handleUpdateKey = async (
    id: string,
    payload: {
      name: string;
      description: string;
      scopes: ApiScope[];
      rateLimitPerMin: number;
      ipAllowlist: string[];
    }
  ) => {
    if (portalMode === 'user') {
      const existing = userKeys.find((k) => k.id === id);
      if (!existing) throw new Error('API key not found.');
      const trimmedName = payload.name.trim();
      if (trimmedName.length < 2 || trimmedName.length > 80) {
        throw new Error('Key name must be between 2 and 80 characters.');
      }
      if (payload.ipAllowlist.some((ip) => !validateIpOrCidr(ip))) {
        throw new Error('IP allowlist contains an invalid IPv4, IPv6, or CIDR address.');
      }
      const nextScopes = payload.scopes.filter((s) => USER_ALLOWED_SCOPES.includes(s));
      if (nextScopes.length === 0) {
        throw new Error('Pilih minimal satu scope user.');
      }
      const boundedRate = Math.min(Math.max(10, payload.rateLimitPerMin), USER_MAX_RATE_LIMIT);

      const updatedKey: ApiKeyRecord = {
        ...existing,
        name: trimmedName,
        description: payload.description.trim(),
        scopes: nextScopes,
        rateLimitPerMin: boundedRate,
        ipAllowlist: payload.ipAllowlist,
      };

      const auditEntry: AuditLogEntry = {
        id: createUserAuditId(),
        timestamp: new Date().toISOString(),
        event: 'key.updated',
        keyId: id,
        keyName: updatedKey.name,
        keyPrefix: `${updatedKey.prefix}...${updatedKey.lastFour}`,
        actor: user?.email || 'user-portal',
        outcome: 'success',
        statusCode: 200,
        detail: `Updated personal key (${updatedKey.scopes.length} scopes, ${updatedKey.rateLimitPerMin} req/min)`,
        ipAddress: 'browser-client',
      };

      setUserKeys((prev) => prev.map((k) => (k.id === id ? updatedKey : k)));
      setUserLogs((prev) => [auditEntry, ...prev]);
      return;
    }

    if (!isAdminAuthenticated || !user) {
      throw new Error('Admin authentication required.');
    }

    const existing = adminRawDocs.find((d) => d.id === id);
    if (!existing) throw new Error('API key not found.');

    const { updatedDoc, auditEntry } = await updateFirestoreKeyPolicy(
      user.uid,
      user.email || user.uid,
      existing,
      payload
    );

    const nextDocs = adminRawDocs.map((d) => (d.id === id ? updatedDoc : d));
    setAdminRawDocs(nextDocs);
    setAdminKeys(nextDocs.map(toPublicApiKey));
    setAdminLogs((prev) => [auditEntry, ...prev]);
    await syncServerIndex(nextDocs);
  };

  const handleRotateKey = async (id: string) => {
    if (portalMode === 'user') {
      const existing = userKeys.find((k) => k.id === id);
      if (!existing) throw new Error('API key not found.');

      const material = await generatePreviewKeyMaterial(existing.environment);
      const rotatedAt = new Date().toISOString();
      const updatedKey: ApiKeyRecord = {
        ...existing,
        prefix: material.prefix,
        lastFour: material.lastFour,
        rotatedAt,
        rotationCount: existing.rotationCount + 1,
      };

      const auditEntry: AuditLogEntry = {
        id: createUserAuditId(),
        timestamp: rotatedAt,
        event: 'key.rotated',
        keyId: id,
        keyName: updatedKey.name,
        keyPrefix: `${material.prefix}...${material.lastFour}`,
        actor: user?.email || 'user-portal',
        outcome: 'success',
        statusCode: 200,
        detail: `Rotated personal API credential (rotation #${updatedKey.rotationCount})`,
        ipAddress: 'browser-client',
      };

      setUserHashes((prev) => ({ ...prev, [id]: material.keyHash }));
      setUserKeys((prev) => prev.map((k) => (k.id === id ? updatedKey : k)));
      setUserLogs((prev) => [auditEntry, ...prev]);
      setSelectedKeyId(null);
      setRevealedKey({ key: updatedKey, rawSecret: material.rawSecret, mode: 'rotated' });
      setCreateModalOpen(true);
      return;
    }

    if (!isAdminAuthenticated || !user) {
      throw new Error('Admin authentication required.');
    }

    const existing = adminRawDocs.find((d) => d.id === id);
    if (!existing) throw new Error('API key not found.');

    const { updatedDoc, publicKey, rawSecret, auditEntry } = await rotateFirestoreKey(
      user.uid,
      user.email || user.uid,
      existing
    );

    const nextDocs = adminRawDocs.map((d) => (d.id === id ? updatedDoc : d));
    setAdminRawDocs(nextDocs);
    setAdminKeys(nextDocs.map(toPublicApiKey));
    setAdminLogs((prev) => [auditEntry, ...prev]);
    await syncServerIndex(nextDocs);

    setSelectedKeyId(null);
    setRevealedKey({ key: publicKey, rawSecret, mode: 'rotated' });
    setCreateModalOpen(true);
  };

  const handleRevokeKey = async (id: string) => {
    if (portalMode === 'user') {
      const existing = userKeys.find((k) => k.id === id);
      if (!existing) throw new Error('API key not found.');

      const revokedAt = new Date().toISOString();
      const updatedKey: ApiKeyRecord = {
        ...existing,
        revokedAt,
        status: 'revoked',
      };

      const auditEntry: AuditLogEntry = {
        id: createUserAuditId(),
        timestamp: revokedAt,
        event: 'key.revoked',
        keyId: id,
        keyName: updatedKey.name,
        keyPrefix: `${updatedKey.prefix}...${updatedKey.lastFour}`,
        actor: user?.email || 'user-portal',
        outcome: 'success',
        statusCode: 200,
        detail: 'Revoked personal key in User Dashboard',
        ipAddress: 'browser-client',
      };

      setUserKeys((prev) => prev.map((k) => (k.id === id ? updatedKey : k)));
      setUserLogs((prev) => [auditEntry, ...prev]);
      return;
    }

    if (!isAdminAuthenticated || !user) {
      throw new Error('Admin authentication required.');
    }

    const existing = adminRawDocs.find((d) => d.id === id);
    if (!existing) throw new Error('API key not found.');

    const { updatedDoc, auditEntry } = await revokeFirestoreKey(
      user.uid,
      user.email || user.uid,
      existing
    );

    const nextDocs = adminRawDocs.map((d) => (d.id === id ? updatedDoc : d));
    setAdminRawDocs(nextDocs);
    setAdminKeys(nextDocs.map(toPublicApiKey));
    setAdminLogs((prev) => [auditEntry, ...prev]);
    await syncServerIndex(nextDocs);
  };

  const handleDeleteKey = async (id: string) => {
    if (portalMode === 'user') {
      const existing = userKeys.find((k) => k.id === id);
      if (!existing) throw new Error('API key not found.');

      const auditEntry: AuditLogEntry = {
        id: createUserAuditId(),
        timestamp: new Date().toISOString(),
        event: 'key.deleted',
        keyId: id,
        keyName: existing.name,
        keyPrefix: `${existing.prefix}...${existing.lastFour}`,
        actor: user?.email || 'user-portal',
        outcome: 'success',
        statusCode: 200,
        detail: 'Deleted revoked personal key',
        ipAddress: 'browser-client',
      };

      setUserKeys((prev) => prev.filter((k) => k.id !== id));
      setUserHashes((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setUserLogs((prev) => [auditEntry, ...prev]);
      setSelectedKeyId(null);
      return;
    }

    if (!isAdminAuthenticated || !user) {
      throw new Error('Admin authentication required.');
    }

    const existing = adminRawDocs.find((d) => d.id === id);
    if (!existing) throw new Error('API key not found.');

    const auditEntry = await deleteFirestoreKey(user.uid, user.email || user.uid, existing);

    const nextDocs = adminRawDocs.filter((d) => d.id !== id);
    setAdminRawDocs(nextDocs);
    setAdminKeys(nextDocs.map(toPublicApiKey));
    setAdminLogs((prev) => [auditEntry, ...prev]);
    setSelectedKeyId(null);
    await syncServerIndex(nextDocs);
  };

  const handleVerificationComplete = async (
    result: VerifyKeyResult,
    requiredScope: string,
    simulatedIp: string
  ) => {
    if (portalMode === 'user') {
      const matched = result.keyId ? userKeys.find((k) => k.id === result.keyId) : undefined;
      if (result.valid && matched) {
        setUserKeys((prev) =>
          prev.map((k) =>
            k.id === matched.id
              ? {
                  ...k,
                  requestCount: k.requestCount + 1,
                  lastUsedAt: result.verifiedAt,
                }
              : k
          )
        );
      }

      const auditEntry: AuditLogEntry = {
        id: createUserAuditId(),
        timestamp: result.verifiedAt,
        event: result.valid ? 'auth.verified' : 'auth.rejected',
        keyId: matched ? matched.id : null,
        keyName: matched ? matched.name : result.name || 'Unrecognized Credential',
        keyPrefix: matched ? `${matched.prefix}...${matched.lastFour}` : 'unknown',
        actor: 'user-verifier',
        outcome: result.valid ? 'success' : 'denied',
        statusCode: result.statusCode,
        detail: result.valid
          ? requiredScope
            ? `Verified scope ${requiredScope}`
            : 'Verified personal credential'
          : result.error || 'Verification denied',
        ipAddress: simulatedIp || 'browser-client',
      };

      setUserLogs((prev) => [auditEntry, ...prev]);
      return;
    }

    if (!isAdminAuthenticated || !user) return;

    const matchedDoc = result.keyId ? adminRawDocs.find((d) => d.id === result.keyId) : undefined;
    const keyPrefix = matchedDoc ? `${matchedDoc.prefix}...${matchedDoc.lastFour}` : 'unknown';

    const { updatedDoc, auditEntry } = await recordVerificationTelemetry(
      user.uid,
      result.valid ? matchedDoc : undefined,
      {
        event: result.valid ? 'auth.verified' : 'auth.rejected',
        keyId: matchedDoc ? matchedDoc.id : null,
        keyName: matchedDoc ? matchedDoc.name : result.name || 'Unrecognized Credential',
        keyPrefix,
        actor: 'api-verifier',
        outcome: result.valid ? 'success' : 'denied',
        statusCode: result.statusCode,
        detail: result.valid
          ? requiredScope
            ? `Verified scope ${requiredScope}`
            : 'Verified active credential'
          : result.error || 'Verification denied',
        ipAddress: simulatedIp || 'browser-client',
      },
      result.valid ? result.verifiedAt : undefined
    );

    if (updatedDoc) {
      const nextDocs = adminRawDocs.map((d) => (d.id === updatedDoc.id ? updatedDoc : d));
      setAdminRawDocs(nextDocs);
      setAdminKeys(nextDocs.map(toPublicApiKey));
    }
    setAdminLogs((prev) => [auditEntry, ...prev]);
  };

  const openCreateModal = () => {
    setRevealedKey(null);
    setCreateModalOpen(true);
  };

  const activeKeys = portalMode === 'user' ? userKeys : adminKeys;
  const activeLogs = portalMode === 'user' ? userLogs : adminLogs;
  const selectedKey = activeKeys.find((k) => k.id === selectedKeyId) || null;
  const navItems = portalMode === 'user' ? USER_NAV_ITEMS : ADMIN_NAV_ITEMS;
  const activeNav = navItems.find((n) => n.id === activeTab) || navItems[0];

  const liveAdminCount = adminKeys.filter((k) => k.environment === 'live' && k.status === 'active').length;
  const privilegedAdminCount = adminKeys.filter(
    (k) => k.scopes.includes('admin:keys') && (k.status === 'active' || k.status === 'expiring_soon')
  ).length;
  const ipRestrictedCount = adminKeys.filter((k) => k.ipAllowlist.length > 0).length;

  return (
    <div className="min-h-screen flex bg-[#F4F9FF] text-[#1E3A5F]">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#0F3D7A]/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-64 bg-[#1565C0] text-white border-r border-[#0D47A1] flex flex-col transition-transform duration-150 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-6 border-b border-white/15 flex items-center justify-between">
          <a
            href={portalMode === 'admin' ? '/admin' : '/user'}
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('keys');
              setMobileMenuOpen(false);
            }}
            className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            <span className="w-2.5 h-2.5 rounded-sm bg-[#FFC107] shrink-0" aria-hidden="true" />
            <span>ABI-KeyGen</span>
          </a>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-white/80 hover:text-white rounded-md"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Switcher between Dashboard User & Dashboard Admin */}
        <div className="px-3 pt-4 pb-2 border-b border-white/15">
          <div className="text-[11px] font-medium text-[#BBDEFB] px-1 mb-2">
            Pilih Halaman Dashboard
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0D47A1]/70 border border-white/15">
            <button
              type="button"
              onClick={() => switchPortalMode('user')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                portalMode === 'user'
                  ? 'bg-[#FFC107] text-[#0F3D7A] font-semibold shadow-xs'
                  : 'text-white/90 hover:text-white hover:bg-white/10 font-medium'
              }`}
            >
              <UserIcon className="w-3.5 h-3.5 shrink-0" />
              <span>User</span>
            </button>
            <button
              type="button"
              onClick={() => switchPortalMode('admin')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                portalMode === 'admin'
                  ? 'bg-[#FFC107] text-[#0F3D7A] font-semibold shadow-xs'
                  : 'text-white/90 hover:text-white hover:bg-white/10 font-medium'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Admin</span>
            </button>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Dashboard navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const disabled = portalMode === 'admin' && !isAdminAuthenticated;
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  disabled
                    ? 'opacity-45 cursor-not-allowed text-white/70'
                    : active
                      ? 'bg-[#FFC107] text-[#0F3D7A] font-semibold shadow-xs'
                      : 'font-medium text-white/90 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active && !disabled ? 'text-[#0F3D7A]' : 'text-[#FFE082]'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/15 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            {!avatarFailed ? (
              <img
                src={user?.photoURL || defaultAvatar}
                alt="Workspace account portrait"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-9 h-9 rounded-lg object-cover border border-white/30 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-lg bg-[#FFC107] text-[#0F3D7A] text-xs font-bold flex items-center justify-center shrink-0">
                AK
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-medium text-white truncate">
                {user
                  ? user.displayName || (isAuthorizedAdmin ? 'Admin Utama' : 'User Google')
                  : 'Pengguna Tamu'}
              </div>
              <div className="text-xs text-[#BBDEFB] truncate">
                {user
                  ? `${isAuthorizedAdmin ? 'Admin' : 'User'} · ${user.email}`
                  : portalMode === 'admin'
                    ? 'Login admin diperlukan'
                    : 'Mode Dashboard User'}
              </div>
            </div>
          </div>
          {user && (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title="Sign out"
              aria-label="Sign out"
              className="p-2 text-white/80 hover:text-white rounded-lg hover:bg-white/10 shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-[#BFDBFE] px-4 sm:px-8 flex items-center justify-between gap-8 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#1565C0] hover:text-[#0F3D7A] rounded-lg"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#4A6B94] whitespace-nowrap">
                {portalMode === 'user' ? 'Dashboard User' : 'Dashboard Admin'}
              </span>
              <span className="text-[#93C5FD]" aria-hidden="true">/</span>
              <span className="font-semibold text-[#0F3D7A] truncate">
                {portalMode === 'admin' && !isAdminAuthenticated ? 'Verifikasi Admin' : activeNav.label}
              </span>
            </div>
          </div>

          {(portalMode === 'user' || isAdminUnlocked) && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1976D2] hover:bg-[#1565C0] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1976D2]"
            >
              <Plus className="w-4 h-4" />
              Buat Kunci Baru
            </button>
          )}
        </header>

        <main className="flex-1 px-4 sm:px-8 py-8 max-w-[1280px] w-full mx-auto space-y-6">
          {portalMode === 'admin' && !isAdminAuthenticated ? (
            <AdminAuthGate
              user={user}
              authLoading={authLoading}
              authError={authError}
              onAdminSignIn={() => void handleGoogleSignIn()}
              onSignOut={() => void handleSignOut()}
              onSwitchToUser={() => switchPortalMode('user')}
            />
          ) : (
            <>
              {portalMode === 'user' ? (
                <div className="bg-white border border-[#FFC107] rounded-xl overflow-hidden">
                  <div className="bg-[#FFE082]/70 px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="p-2 rounded-lg bg-[#FFC107] text-[#0F3D7A] shrink-0">
                        <Eye className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#0F3D7A]">
                          Dashboard User — Portal API Key Mandiri
                        </div>
                        <p className="text-xs sm:text-sm text-[#1E3A5F] mt-0.5 leading-relaxed">
                          Kelola kunci API personal Anda (maks. 5.000 req/min & scope standar pengembang) tersimpan otomatis di sesi browser ini.
                          {isAuthorizedAdmin && ' Anda masuk sebagai Admin dan dapat berpindah ke Dashboard Admin kapan saja.'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleResetUserSandbox}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F3D7A] bg-white border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset Data User
                      </button>

                      {isAuthorizedAdmin ? (
                        <button
                          type="button"
                          onClick={() => switchPortalMode('admin')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1565C0] hover:bg-[#0D47A1] rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-[#FFC107]" />
                          Buka Dashboard Admin
                        </button>
                      ) : !user ? (
                        <GoogleSignInButton
                          onClick={() => void handleGoogleSignIn()}
                          loading={authLoading}
                          label="Sign in with Google"
                        />
                      ) : null}
                    </div>
                  </div>

                  {authError && (
                    <div className="px-5 py-2.5 text-xs text-red-800 bg-red-50 border-t border-red-200">
                      {authError}
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-white border border-[#BFDBFE] rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 rounded-lg bg-[#FFC107] text-[#0F3D7A] shrink-0">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#0F3D7A]">
                        Dashboard Admin — Firebase Firestore Vault Aktif
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#4A6B94] mt-0.5 tabular-nums">
                        <span>Admin: {user?.email}</span>
                        <span aria-hidden="true">·</span>
                        <span>{liveAdminCount} kunci produksi aktif</span>
                        <span aria-hidden="true">·</span>
                        <span>{privilegedAdminCount} kunci admin:keys</span>
                        <span aria-hidden="true">·</span>
                        <span>{ipRestrictedCount} dibatasi IP</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => switchPortalMode('user')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F3D7A] bg-[#FFE082] hover:bg-[#FFC107] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <UserIcon className="w-3.5 h-3.5" />
                    Lihat Dashboard User
                  </button>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#0F3D7A]">
                    {portalMode === 'user' ? (
                      <>
                        {activeTab === 'keys' && 'API Keys Saya'}
                        {activeTab === 'verify' && 'Uji & Verifikasi Token'}
                        {activeTab === 'audit' && 'Aktivitas Kunci Saya'}
                        {activeTab === 'scopes' && 'Access Scopes'}
                      </>
                    ) : (
                      <>
                        {activeTab === 'keys' && 'Admin API Keys Vault'}
                        {activeTab === 'verify' && 'Test & Verify Credentials'}
                        {activeTab === 'audit' && 'Security Audit Log'}
                        {activeTab === 'scopes' && 'Access Scopes Governance'}
                        {activeTab === 'drive' && 'Google Drive Vault Backup'}
                      </>
                    )}
                  </h1>
                  <p className="text-sm text-[#1E3A5F] mt-1 max-w-2xl">
                    {portalMode === 'user' ? (
                      <>
                        {activeTab === 'keys' &&
                          'Buat, salin, rotasi, dan cabut API key personal Anda dengan scope pengembang aman.'}
                        {activeTab === 'verify' &&
                          'Validasi token Bearer yang Anda buat pada dashboard user terhadap hash SHA-256 dan scope.'}
                        {activeTab === 'audit' &&
                          'Riwayat kronologis pembuatan, rotasi, pencabutan, dan pengujian kunci API Anda.'}
                        {activeTab === 'scopes' &&
                          'Daftar izin endpoint yang tersedia untuk akun user serta scope khusus administrator.'}
                      </>
                    ) : (
                      <>
                        {activeTab === 'keys' &&
                          'Issue cryptographic credentials persisted in Firestore, enforce least-privilege scopes, and rotate secrets without downtime.'}
                        {activeTab === 'verify' &&
                          'Validate Bearer tokens against SHA-256 vault hashes, IP allowlists, and per-minute rate limits.'}
                        {activeTab === 'audit' &&
                          'Chronological record of credential creations, rotations, revocations, and verification requests.'}
                        {activeTab === 'scopes' &&
                          'Full permission boundaries enforced across administrative and production endpoints.'}
                        {activeTab === 'drive' &&
                          'Browse Google Drive files, back up non-sensitive key metadata, and manage configuration files with explicit confirmation.'}
                      </>
                    )}
                  </p>
                </div>
              </div>

              {portalMode === 'admin' && adminFetchError && (
                <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-4 text-sm text-red-800">
                  <span className="truncate">{adminFetchError}</span>
                  <button
                    type="button"
                    onClick={() => void fetchAdminKeys()}
                    className="px-3 py-1.5 text-xs font-medium bg-white border border-red-200 rounded-lg hover:bg-red-50 whitespace-nowrap"
                  >
                    Retry
                  </button>
                </div>
              )}

              {activeTab === 'keys' && (
                <>
                  <KeysTableView
                    keys={activeKeys}
                    loading={portalMode === 'admin' ? loadingAdminKeys : false}
                    searchQuery={searchQuery}
                    onSearchChange={setSearchQuery}
                    envFilter={envFilter}
                    onEnvFilterChange={setEnvFilter}
                    statusFilter={statusFilter}
                    onStatusFilterChange={setStatusFilter}
                    onSelectKey={(key) => setSelectedKeyId(key.id)}
                    onOpenCreate={openCreateModal}
                  />
                  {portalMode === 'user' && (
                    <UserQuickStartStrip
                      latestKey={userKeys[0]}
                      onOpenVerify={() => setActiveTab('verify')}
                    />
                  )}
                </>
              )}

              {activeTab === 'verify' && (
                <VerifyPlaygroundView
                  initialToken={playgroundToken}
                  onLocalVerify={
                    portalMode === 'user'
                      ? (token, requiredScope, simulatedIp) =>
                          verifyPreviewToken(token, userKeys, userHashes, requiredScope, simulatedIp)
                      : undefined
                  }
                  onStaticFallbackVerify={
                    portalMode === 'admin'
                      ? (token, requiredScope, simulatedIp) =>
                          verifyPreviewToken(
                            token,
                            adminKeys,
                            Object.fromEntries(adminRawDocs.map((d) => [d.id, d.keyHash])),
                            requiredScope,
                            simulatedIp
                          )
                      : undefined
                  }
                  onVerificationComplete={(result, requiredScope, simulatedIp) => {
                    void handleVerificationComplete(result, requiredScope, simulatedIp);
                  }}
                />
              )}

              {activeTab === 'audit' && (
                <AuditLogView
                  logs={activeLogs}
                  loading={portalMode === 'admin' ? loadingAdminLogs : false}
                  onRefresh={() => {
                    if (portalMode === 'admin' && isAdminAuthenticated) {
                      void fetchAdminAuditLogs();
                    }
                  }}
                />
              )}

              {activeTab === 'scopes' && <ScopesReferenceView />}

              {portalMode === 'admin' && activeTab === 'drive' && (
                <GoogleDriveView keys={adminKeys} logs={adminLogs} />
              )}
            </>
          )}
        </main>
      </div>

      <CreateKeyModal
        isOpen={createModalOpen}
        portalMode={portalMode}
        revealedKey={revealedKey}
        onClose={() => {
          setCreateModalOpen(false);
          setRevealedKey(null);
        }}
        onCreate={handleCreateKey}
        onTestKey={(rawSecret) => {
          setPlaygroundToken(rawSecret);
          setActiveTab('verify');
        }}
      />

      <KeyInspectorDrawer
        apiKey={selectedKey}
        portalMode={portalMode}
        onClose={() => setSelectedKeyId(null)}
        onUpdate={handleUpdateKey}
        onRotate={handleRotateKey}
        onRevoke={handleRevokeKey}
        onDelete={handleDeleteKey}
      />
    </div>
  );
}
