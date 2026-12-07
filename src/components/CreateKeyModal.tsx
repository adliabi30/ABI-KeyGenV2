import { useState, type FormEvent } from 'react';
import { AlertTriangle, Check, Copy, Terminal, X } from 'lucide-react';
import { API_SCOPES, type ApiKeyRecord, type ApiScope, type CreateKeyInput, type KeyEnvironment } from '../types/apiKeys';

interface CreateKeyModalProps {
  isOpen: boolean;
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
  revealedKey,
  onClose,
  onCreate,
  onTestKey,
}: CreateKeyModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [environment, setEnvironment] = useState<KeyEnvironment>('live');
  const [expiresInDays, setExpiresInDays] = useState<number | null>(90);
  const [scopes, setScopes] = useState<ApiScope[]>(['read:projects', 'keys:verify']);
  const [rateLimitPerMin, setRateLimitPerMin] = useState('1000');
  const [ipAllowlistRaw, setIpAllowlistRaw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  if (!isOpen) return null;

  const toggleScope = (scopeId: ApiScope) => {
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
    setEnvironment('live');
    setExpiresInDays(90);
    setScopes(['read:projects', 'keys:verify']);
    setRateLimitPerMin('1000');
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
    if (scopes.length === 0) {
      setError('Select at least one permission scope.');
      return;
    }

    const parsedRate = Number(rateLimitPerMin);
    if (!Number.isInteger(parsedRate) || parsedRate < 10 || parsedRate > 100000) {
      setError('Rate limit must be a whole number between 10 and 100,000 requests per minute.');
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
        scopes,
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-key-dialog-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="create-key-dialog-title" className="text-lg font-semibold text-slate-900">
              {revealedKey
                ? revealedKey.mode === 'rotated'
                  ? 'New rotated secret key'
                  : 'API key created'
                : 'Create API key'}
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              {revealedKey
                ? `${revealedKey.key.name} · ${revealedKey.key.environment === 'live' ? 'Production' : 'Test'}`
                : 'Issue a scoped, cryptographically signed Bearer credential.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors focus-visible:outline-2 focus-visible:outline-blue-600"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {revealedKey ? (
          <div className="p-6 space-y-5 overflow-y-auto">
            <div className="flex items-start gap-3 p-4 rounded-lg border border-amber-200 bg-amber-50/70 text-amber-950">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-sm leading-relaxed">
                <p className="font-semibold">Save this secret key now</p>
                <p className="text-amber-900/80 mt-0.5">
                  For security, ABI-KeyGen hashes your credential immediately and never stores or displays the raw secret again.
                </p>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-slate-600">Secret API key</span>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  {revealedKey.key.scopes.length} scope{revealedKey.key.scopes.length === 1 ? '' : 's'} · {revealedKey.key.rateLimitPerMin} req/min
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 bg-slate-950 text-slate-100 border border-slate-800 rounded-lg px-4 py-3">
                <code className="font-mono text-xs sm:text-sm break-all select-all">
                  {revealedKey.rawSecret}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopy(revealedKey.rawSecret, 'secret')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-white rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-500"
                >
                  {copiedSecret ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedSecret ? 'Copied' : 'Copy key'}
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-slate-600">Environment variable snippet</span>
                <button
                  type="button"
                  onClick={() => handleCopy(`ABI_KEYGEN_API_KEY="${revealedKey.rawSecret}"`, 'env')}
                  className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                >
                  {copiedEnv ? 'Copied .env line' : 'Copy .env line'}
                </button>
              </div>
              <pre className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 text-xs font-mono text-slate-700 overflow-x-auto">
                {`ABI_KEYGEN_API_KEY="${revealedKey.rawSecret}"`}
              </pre>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  const secret = revealedKey.rawSecret;
                  handleClose();
                  onTestKey(secret);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Terminal className="w-4 h-4 text-slate-500" />
                Test in Verify Console
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
                <label htmlFor="key-name" className="block text-sm font-medium text-slate-800 mb-1.5">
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
                  className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <span className="block text-sm font-medium text-slate-800 mb-1.5">Environment</span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setEnvironment('live')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      environment === 'live'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Production (ks_live_)
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnvironment('test')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      environment === 'test'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Test (ks_test_)
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="key-desc" className="block text-sm font-medium text-slate-800 mb-1.5">
                Description <span className="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                id="key-desc"
                type="text"
                maxLength={200}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Where this key is deployed or which service owns it"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-slate-800">Permission scopes</span>
                <div className="flex items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setScopes(['read:projects', 'read:billing', 'keys:verify'])}
                    className="text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline"
                  >
                    Read-only
                  </button>
                  <button
                    type="button"
                    onClick={() => setScopes(API_SCOPES.map((s) => s.id))}
                    className="text-blue-700 hover:text-blue-800 underline-offset-2 hover:underline"
                  >
                    Select all
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {API_SCOPES.map((scope) => {
                  const checked = scopes.includes(scope.id);
                  return (
                    <label
                      key={scope.id}
                      className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition-colors ${
                        checked
                          ? 'border-blue-600 bg-blue-50/40'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleScope(scope.id)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-medium text-slate-900">{scope.id}</span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span
                            className={
                              scope.risk === 'Critical'
                                ? 'text-red-700 font-medium'
                                : scope.risk === 'Elevated'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                            }
                          >
                            {scope.risk}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 leading-snug">{scope.description}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="key-expiration" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Expiration
                </label>
                <select
                  id="key-expiration"
                  value={expiresInDays === null ? 'never' : String(expiresInDays)}
                  onChange={(e) => setExpiresInDays(e.target.value === 'never' ? null : Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                >
                  {EXPIRATION_OPTIONS.map((opt) => (
                    <option key={opt.label} value={opt.days === null ? 'never' : String(opt.days)}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="key-rate-limit" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Rate limit (req / min)
                </label>
                <input
                  id="key-rate-limit"
                  type="number"
                  min={10}
                  max={100000}
                  value={rateLimitPerMin}
                  onChange={(e) => setRateLimitPerMin(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label htmlFor="key-ip-allowlist" className="block text-sm font-medium text-slate-800 mb-1.5">
                  IP allowlist <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  id="key-ip-allowlist"
                  type="text"
                  value={ipAllowlistRaw}
                  onChange={(e) => setIpAllowlistRaw(e.target.value)}
                  placeholder="35.192.10.18, 10.0.0.0/8"
                  className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {submitting ? 'Generating key...' : 'Generate API key'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
