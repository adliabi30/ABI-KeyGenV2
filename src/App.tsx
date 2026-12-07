import { useCallback, useEffect, useState } from 'react';
import { HardDrive, History, KeyRound, Menu, Plus, ShieldCheck, Terminal, X } from 'lucide-react';
import { AuditLogView } from './components/AuditLogView';
import { CreateKeyModal } from './components/CreateKeyModal';
import { GoogleDriveView } from './components/GoogleDriveView';
import { KeyInspectorDrawer } from './components/KeyInspectorDrawer';
import { KeysTableView } from './components/KeysTableView';
import { ScopesReferenceView } from './components/ScopesReferenceView';
import { VerifyPlaygroundView } from './components/VerifyPlaygroundView';
import type {
  ApiKeyRecord,
  ApiScope,
  AuditLogEntry,
  CreateKeyInput,
  KeyEnvironment,
  KeyStatus,
} from './types/apiKeys';

type WorkspaceTab = 'keys' | 'verify' | 'audit' | 'scopes' | 'drive';

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string; icon: typeof KeyRound }> = [
  { id: 'keys', label: 'API Keys', icon: KeyRound },
  { id: 'verify', label: 'Test & Verify', icon: Terminal },
  { id: 'audit', label: 'Audit Log', icon: History },
  { id: 'scopes', label: 'Access Scopes', icon: ShieldCheck },
  { id: 'drive', label: 'Google Drive', icon: HardDrive },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('keys');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(true);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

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

  const fetchKeys = useCallback(async () => {
    setLoadingKeys(true);
    setFetchError(null);
    try {
      const response = await fetch('/api/keys');
      if (!response.ok) {
        throw new Error('Failed to load API keys.');
      }
      const data = (await response.json()) as { keys: ApiKeyRecord[] };
      setKeys(data.keys);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Unable to reach vault API.');
    } finally {
      setLoadingKeys(false);
    }
  }, []);

  const fetchAuditLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const response = await fetch('/api/audit-logs');
      if (response.ok) {
        const data = (await response.json()) as { logs: AuditLogEntry[] };
        setLogs(data.logs);
      }
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  useEffect(() => {
    void fetchKeys();
    void fetchAuditLogs();
  }, [fetchKeys, fetchAuditLogs]);

  const handleCreateKey = async (input: CreateKeyInput) => {
    const response = await fetch('/api/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = (await response.json()) as { key?: ApiKeyRecord; rawSecret?: string; error?: string };
    if (!response.ok || !data.key || !data.rawSecret) {
      throw new Error(data.error || 'Unable to create API key.');
    }

    setKeys((prev) => [data.key!, ...prev]);
    setRevealedKey({ key: data.key, rawSecret: data.rawSecret, mode: 'created' });
    void fetchAuditLogs();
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
    const response = await fetch(`/api/keys/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await response.json()) as { key?: ApiKeyRecord; error?: string };
    if (!response.ok || !data.key) {
      throw new Error(data.error || 'Unable to update key.');
    }
    setKeys((prev) => prev.map((k) => (k.id === id ? data.key! : k)));
    void fetchAuditLogs();
  };

  const handleRotateKey = async (id: string) => {
    const response = await fetch(`/api/keys/${id}/rotate`, { method: 'POST' });
    const data = (await response.json()) as { key?: ApiKeyRecord; rawSecret?: string; error?: string };
    if (!response.ok || !data.key || !data.rawSecret) {
      throw new Error(data.error || 'Unable to rotate key.');
    }
    setKeys((prev) => prev.map((k) => (k.id === id ? data.key! : k)));
    setSelectedKeyId(null);
    setRevealedKey({ key: data.key, rawSecret: data.rawSecret, mode: 'rotated' });
    setCreateModalOpen(true);
    void fetchAuditLogs();
  };

  const handleRevokeKey = async (id: string) => {
    const response = await fetch(`/api/keys/${id}/revoke`, { method: 'POST' });
    const data = (await response.json()) as { key?: ApiKeyRecord; error?: string };
    if (!response.ok || !data.key) {
      throw new Error(data.error || 'Unable to revoke key.');
    }
    setKeys((prev) => prev.map((k) => (k.id === id ? data.key! : k)));
    void fetchAuditLogs();
  };

  const handleDeleteKey = async (id: string) => {
    const response = await fetch(`/api/keys/${id}`, { method: 'DELETE' });
    const data = (await response.json()) as { deleted?: boolean; error?: string };
    if (!response.ok || !data.deleted) {
      throw new Error(data.error || 'Unable to delete key.');
    }
    setKeys((prev) => prev.filter((k) => k.id !== id));
    setSelectedKeyId(null);
    void fetchAuditLogs();
  };

  const openCreateModal = () => {
    setRevealedKey(null);
    setCreateModalOpen(true);
  };

  const selectedKey = keys.find((k) => k.id === selectedKeyId) || null;
  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab)!;

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-150 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-6 border-b border-slate-200 flex items-center justify-between">
          <a
            href="#keys"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('keys');
              setMobileMenuOpen(false);
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            ABI-KeyGen
          </a>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-800 rounded-md"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-100 text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 flex items-center gap-3">
          {!avatarFailed ? (
            <img
              src="/src/assets/images/avatar_developer_owner_1796605542334.jpg"
              alt="Workspace owner portrait"
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
              className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">
              AA
            </div>
          )}
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 truncate">Adli Abi</div>
            <div className="text-xs text-slate-500 truncate">Workspace Owner</div>
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-8 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 whitespace-nowrap">Workspace</span>
              <span className="text-slate-300" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate">{activeNav.label}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Plus className="w-4 h-4" />
            Create API key
          </button>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-8 max-w-[1280px] w-full mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
                {activeTab === 'keys' && 'API keys'}
                {activeTab === 'verify' && 'Test and verify credentials'}
                {activeTab === 'audit' && 'Security audit log'}
                {activeTab === 'scopes' && 'Access scopes'}
                {activeTab === 'drive' && 'Google Drive'}
              </h1>
              <p className="text-sm text-slate-600 mt-1 max-w-2xl">
                {activeTab === 'keys' &&
                  'Issue cryptographic credentials, enforce least-privilege scopes, and rotate secrets without downtime.'}
                {activeTab === 'verify' &&
                  'Validate Bearer tokens against live SHA-256 vault hashes, IP allowlists, and per-minute rate limits.'}
                {activeTab === 'audit' &&
                  'Chronological record of credential creations, rotations, revocations, and verification requests.'}
                {activeTab === 'scopes' &&
                  'Permission boundaries enforced on every authenticated request to protected endpoints.'}
                {activeTab === 'drive' &&
                  'Browse Google Drive files, back up non-sensitive key metadata, and manage configuration files with explicit confirmation.'}
              </p>
            </div>
          </div>

          {fetchError && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-center justify-between gap-4 text-sm text-red-800">
              <span>{fetchError}</span>
              <button
                type="button"
                onClick={() => void fetchKeys()}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-red-200 rounded-lg hover:bg-red-50 whitespace-nowrap"
              >
                Retry
              </button>
            </div>
          )}

          {activeTab === 'keys' && (
            <KeysTableView
              keys={keys}
              loading={loadingKeys}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              envFilter={envFilter}
              onEnvFilterChange={setEnvFilter}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              onSelectKey={(key) => setSelectedKeyId(key.id)}
              onOpenCreate={openCreateModal}
            />
          )}

          {activeTab === 'verify' && (
            <VerifyPlaygroundView
              initialToken={playgroundToken}
              onVerificationComplete={() => {
                void fetchKeys();
                void fetchAuditLogs();
              }}
            />
          )}

          {activeTab === 'audit' && (
            <AuditLogView
              logs={logs}
              loading={loadingLogs}
              onRefresh={() => void fetchAuditLogs()}
            />
          )}

          {activeTab === 'scopes' && <ScopesReferenceView />}

          {activeTab === 'drive' && <GoogleDriveView keys={keys} logs={logs} />}
        </main>
      </div>

      <CreateKeyModal
        isOpen={createModalOpen}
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
        onClose={() => setSelectedKeyId(null)}
        onUpdate={handleUpdateKey}
        onRotate={handleRotateKey}
        onRevoke={handleRevokeKey}
        onDelete={handleDeleteKey}
      />
    </div>
  );
}
