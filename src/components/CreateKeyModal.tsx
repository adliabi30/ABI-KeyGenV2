import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, Copy, Terminal, X } from 'lucide-react';
import { USER_ALLOWED_SCOPES, USER_MAX_RATE_LIMIT } from '../lib/previewSandbox';
import { API_SCOPES, type ApiKeyRecord, type ApiScope, type CreateKeyInput, type KeyEnvironment } from '../types/apiKeys';

interface CreateKeyModalProps {
  isOpen: boolean;
  portalMode?: 'user' | 'admin';
  revealedKey: { key: ApiKeyRecord; rawSecret: string; mode: 'created' | 'rotated' } | null;
  onClose: () => void;
  onCreate: (input: CreateKeyInput) => Promise<void>;
  onTestKey: (rawSecret: string) => void;
}

const EXPIRATION_OPTIONS: Array<{ label: string; days: number | null }> = [
  { label: '30 days', days: 30 },
  { label: '90 days', days: 90 },
  { label: '180 days', days: 180 },
  { label: '1 year', days: 365 },
  { label: 'Never expires', days: null },
];

export function CreateKeyModal({
  isOpen,
  portalMode = 'admin',
  revealedKey,
  onClose,
  onCreate,
  onTestKey,
}: CreateKeyModalProps) {
  const isUserMode = portalMode === 'user';
  const maxRateLimit = isUserMode ? USER_MAX_RATE_LIMIT : 100000;
  const availableScopes: ApiScope[] = isUserMode
    ? USER_ALLOWED_SCOPES
    : API_SCOPES.map((s) => s.id);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [environment, setEnvironment] = useState<KeyEnvironment>(isUserMode ? 'test' : 'live');
  const [expiresInDays, setExpiresInDays] = useState<number | null>(90);
  const [scopes, setScopes] = useState<ApiScope[]>(['read:projects', 'keys:verify']);
  const [rateLimitPerMin, setRateLimitPerMin] = useState(isUserMode ? '600' : '1000');
  const [ipAllowlistRaw, setIpAllowlistRaw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  useEffect(() => {
    if (isOpen && !revealedKey) {
      setEnvironment(isUserMode ? 'test' : 'live');
      setRateLimitPerMin(isUserMode ? '600' : '1000');
      setScopes((prev) => {
        const filtered = prev.filter((s) => availableScopes.includes(s));
        return filtered.length > 0 ? filtered : ['read:projects', 'keys:verify'];
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, portalMode]);

  if (!isOpen) return null;

  const toggleScope = (scopeId: ApiScope) => {
    if (isUserMode && !USER_ALLOWED_SCOPES.includes(scopeId)) return;
    setScopes((prev) =>
      prev.includes(scopeId) ? prev.filter((item) => item !== scopeId) : [...prev, scopeId]
    );
  };

  const handleCopy = async (text: string, target: 'secret' | 'env') => {
    try {
      await navigator.clipboard.writeText(text);
      if (target === 'secret') {
        setCopiedSecret(true);
        setTimeout(() => setCopiedSecret(false), 1800);
      } else {
        setCopiedEnv(true);
        setTimeout(() => setCopiedEnv(false), 1800);
      }
    } catch {
      setError('Clipboard copy was blocked by your browser. Copy the secret manually.');
    }
  };

  const resetForm = () => {
    setName('');
    setDescription('');
    setEnvironment(isUserMode ? 'test' : 'live');
    setExpiresInDays(90);
    setScopes(['read:projects', 'keys:verify']);
    setRateLimitPerMin(isUserMode ? '600' : '1000');
    setIpAllowlistRaw('');
    setError(null);
    setCopiedSecret(false);
    setCopiedEnv(false);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('Enter a descriptive key name (at least 2 characters).');
      return;
    }
    const sanitizedScopes = scopes.filter((s) => availableScopes.includes(s));
    if (sanitizedScopes.length === 0) {
      setError('Select at least one permission scope.');
      return;
    }

    const parsedRate = Number(rateLimitPerMin);
    if (!Number.isInteger(parsedRate) || parsedRate < 10 || parsedRate > maxRateLimit) {
      setError(
        `Rate limit must be a whole number between 10 and ${maxRateLimit.toLocaleString()} requests per minute.`
      );
      return;
    }

    const ipAllowlist = ipAllowlistRaw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

    setSubmitting(true);
    try {
      await onCreate({
        name: trimmedName,
        description: description.trim(),
        environment,
        expiresInDays,
        scopes: sanitizedScopes,
        rateLimitPerMin: parsedRate,
        ipAllowlist,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create API key.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F3D7A]/45 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-key-dialog-title"
    >
      <div className="w-full max-w-2xl bg-white border border-[#BFDBFE] rounded-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#DBEAFE] bg-[#F4F9FF]">
          <div>
            <h2 id="create-key-dialog-title" className="text-lg font-semibold text-[#0F3D7A]">
              {revealedKey
                ? revealedKey.mode === 'rotated'
                  ? 'New rotated secret key'
                  : 'API key created'
                : 'Buat Kunci Baru'}
            </h2>
            <p className="text-sm text-[#3B6EA5] mt-0.5">
              {revealedKey
                ? `${revealedKey.key.name} · ${revealedKey.key.environment === 'live' ? 'Production' : 'Test'}`
                : 'Issue a scoped, cryptographically signed Bearer credential.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 text-[#3B6EA5] hover:text-[#0F3D7A] rounded-lg hover:bg-[#DBEAFE]/60 transition-colors focus-visible:outline-2 focus-visible:outline-[#1976D2]"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {revealedKey ? (
          <div className="p-6 space-y-5 overflow-y-auto">
            <div className="flex items-start gap-3 p-4 rounded-lg border border-[#FFC107] bg-[#FFF8E1] text-[#0F3D7A]">
              <AlertTriangle className="w-5 h-5 text-[#FFA000] shrink-0 mt-0.5" />
              <div className="text-sm leading-relaxed">
                <p className="font-semibold">Save this secret key now</p>
                <p className="text-[#1E3A5F] mt-0.5">
                  For security, ABI-KeyGen hashes your credential immediately and never stores or displays the raw secret again.
                </p>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-[#1E3A5F]">Secret API key</span>
                <span className="text-xs text-[#4A6B94] font-mono tabular-nums">
                  {revealedKey.key.scopes.length} scope{revealedKey.key.scopes.length === 1 ? '' : 's'} · {revealedKey.key.rateLimitPerMin} req/min
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 bg-[#0F3D7A] text-white border border-[#1976D2] rounded-lg px-4 py-3">
                <code className="font-mono text-xs sm:text-sm break-all select-all">
                  {revealedKey.rawSecret}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopy(revealedKey.rawSecret, 'secret')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#FFC107] hover:bg-[#FFA000] text-[#0F3D7A] rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#81D4FA]"
                >
                  {copiedSecret ? <Check className="w-3.5 h-3.5 text-[#0F3D7A]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedSecret ? 'Tersalin' : 'Salin Kunci'}
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-[#1E3A5F]">Environment variable snippet</span>
                <button
                  type="button"
                  onClick={() => handleCopy(`ABI_KEYGEN_API_KEY="${revealedKey.rawSecret}"`, 'env')}
                  className="text-xs font-semibold text-[#1565C0] hover:text-[#1976D2] whitespace-nowrap"
                >
                  {copiedEnv ? 'Copied .env line' : 'Copy .env line'}
                </button>
              </div>
              <pre className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg px-4 py-2.5 text-xs font-mono text-[#0F3D7A] overflow-x-auto">
                {`ABI_KEYGEN_API_KEY="${revealedKey.rawSecret}"`}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-[#DBEAFE]">
              <button
                type="button"
                onClick={() => {
                  const secret = revealedKey.rawSecret;
                  handleClose();
                  onTestKey(secret);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#1565C0] bg-white border border-[#BFDBFE] rounded-lg hover:bg-[#EFF6FF] transition-colors whitespace-nowrap shrink-0"
              >
                <Terminal className="w-4 h-4 text-[#1976D2]" />
                Test in Verify Console
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#1976D2] hover:bg-[#1565C0] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto">
            {error && (
              <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="key-name" className="block text-sm font-medium text-[#0F3D7A] mb-1.5">
                  Key name
                </label>
                <input
                  id="key-name"
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Production Checkout Worker"
                  className="w-full px-3.5 py-2 text-sm bg-white border border-[#BFDBFE] text-[#0F3D7A] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#81D4FA] focus:border-[#1976D2]"
                />
              </div>

              <div>
                <span className="block text-sm font-medium text-[#0F3D7A] mb-1.5">Environment</span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFF6FF] border border-[#DBEAFE] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setEnvironment('live')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      environment === 'live'
                        ? 'bg-[#1976D2] text-white shadow-xs'
                        : 'text-[#1E3A5F] hover:text-[#1565C0]'
                    }`}
                  >
                    Production (ks_live_)
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnvironment('test')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      environment === 'test'
                        ? 'bg-[#1976D2] text-white shadow-xs'
                        : 'text-[#1E3A5F] hover:text-[#1565C0]'
                    }`}
                  >
                    Test (ks_test_)
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="key-desc" className="block text-sm font-medium text-[#0F3D7A] mb-1.5">
                Description <span className="text-[#4A6B94] font-normal">(optional)</span>
              </label>
              <input
                id="key-desc"
                type="text"
                maxLength={200}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Where this key is deployed or which service owns it"
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#BFDBFE] text-[#0F3D7A] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#81D4FA] focus:border-[#1976D2]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-[#0F3D7A]">Permission scopes</span>
                <div className="flex items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setScopes(
                        isUserMode
                          ? ['read:projects', 'keys:verify']
                          : ['read:projects', 'read:billing', 'keys:verify']
                      )
                    }
                    className="text-[#3B6EA5] hover:text-[#0F3D7A] underline-offset-2 hover:underline"
                  >
                    Read-only
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopes(availableScopes)}
                    className="text-[#1565C0] hover:text-[#1976D2] font-medium underline-offset-2 hover:underline"
                  >
                    Select all
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {API_SCOPES.map((scope) => {
                  const isRestrictedForUser = isUserMode && !USER_ALLOWED_SCOPES.includes(scope.id);
                  const checked = !isRestrictedForUser && scopes.includes(scope.id);
                  return (
                    <label
                      key={scope.id}
                      className={`flex items-start gap-2.5 p-3 rounded-lg border transition-colors ${
                        isRestrictedForUser
                          ? 'border-[#DBEAFE] bg-[#F4F9FF] opacity-60 cursor-not-allowed'
                          : checked
                            ? 'border-[#1976D2] bg-[#EFF6FF] cursor-pointer'
                            : 'border-[#DBEAFE] hover:border-[#93C5FD] bg-white cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={isRestrictedForUser}
                        checked={checked}
                        onChange={() => toggleScope(scope.id)}
                        className="mt-0.5 h-4 w-4 rounded border-[#93C5FD] text-[#1976D2] focus:ring-[#1976D2]"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-medium text-[#0F3D7A]">{scope.id}</span>
                          <span aria-hidden="true" className="text-[#93C5FD]">·</span>
                          <span
                            className={
                              isRestrictedForUser
                                ? 'text-[#3B6EA5] font-medium'
                                : scope.risk === 'Critical'
                                  ? 'text-red-700 font-medium'
                                  : scope.risk === 'Elevated'
                                    ? 'text-[#D97706] font-medium'
                                    : 'text-[#4A6B94]'
                            }
                          >
                            {isRestrictedForUser ? 'Admin only' : scope.risk}
                          </span>
                        </div>
                        <p className="text-xs text-[#4A6B94] mt-0.5 leading-snug">{scope.description}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="key-expiration" className="block text-sm font-medium text-[#0F3D7A] mb-1.5">
                  Expiration
                </label>
                <select
                  id="key-expiration"
                  value={expiresInDays === null ? 'never' : String(expiresInDays)}
                  onChange={(e) => setExpiresInDays(e.target.value === 'never' ? null : Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#BFDBFE] text-[#0F3D7A] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#81D4FA] focus:border-[#1976D2]"
                >
                  {EXPIRATION_OPTIONS.map((opt) => (
                    <option key={opt.label} value={opt.days === null ? 'never' : String(opt.days)}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="key-rate-limit" className="block text-sm font-medium text-[#0F3D7A] mb-1.5">
                  Rate limit (req / min)
                </label>
                <input
                  id="key-rate-limit"
                  type="number"
                  min={10}
                  max={maxRateLimit}
                  value={rateLimitPerMin}
                  onChange={(e) => setRateLimitPerMin(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-[#BFDBFE] text-[#0F3D7A] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#81D4FA] focus:border-[#1976D2]"
                />
              </div>

              <div>
                <label htmlFor="key-ip-allowlist" className="block text-sm font-medium text-[#0F3D7A] mb-1.5">
                  IP allowlist <span className="text-[#4A6B94] font-normal">(optional)</span>
                </label>
                <input
                  id="key-ip-allowlist"
                  type="text"
                  value={ipAllowlistRaw}
                  onChange={(e) => setIpAllowlistRaw(e.target.value)}
                  placeholder="35.192.10.18, 10.0.0.0/8"
                  className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-[#BFDBFE] text-[#0F3D7A] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#81D4FA] focus:border-[#1976D2]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#DBEAFE]">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 text-sm font-medium text-[#1565C0] bg-white border border-[#BFDBFE] rounded-lg hover:bg-[#EFF6FF] transition-colors whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#1976D2] hover:bg-[#1565C0] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {submitting ? 'Membuat kunci...' : 'Buat Kunci Baru'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
