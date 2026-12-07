import { useEffect, useState, type FormEvent } from 'react';
import { RotateCw, ShieldOff, Trash2, X } from 'lucide-react';
import { API_SCOPES, type ApiKeyRecord, type ApiScope } from '../types/apiKeys';
import {
  formatDateShort,
  formatNumber,
  formatRelativeTime,
  getStatusLabel,
  getStatusTextClass,
} from '../utils/formatters';

interface KeyInspectorDrawerProps {
  apiKey: ApiKeyRecord | null;
  onClose: () => void;
  onUpdate: (
    id: string,
    payload: {
      name: string;
      description: string;
      scopes: ApiScope[];
      rateLimitPerMin: number;
      ipAllowlist: string[];
    }
  ) => Promise<void>;
  onRotate: (id: string) => Promise<void>;
  onRevoke: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function KeyInspectorDrawer({
  apiKey,
  onClose,
  onUpdate,
  onRotate,
  onRevoke,
  onDelete,
}: KeyInspectorDrawerProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [scopes, setScopes] = useState<ApiScope[]>([]);
  const [rateLimitPerMin, setRateLimitPerMin] = useState('1000');
  const [ipAllowlistRaw, setIpAllowlistRaw] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionPending, setActionPending] = useState<'rotate' | 'revoke' | 'delete' | null>(null);
  const [confirmAction, setConfirmAction] = useState<'rotate' | 'revoke' | 'delete' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (apiKey) {
      setName(apiKey.name);
      setDescription(apiKey.description);
      setScopes(apiKey.scopes);
      setRateLimitPerMin(String(apiKey.rateLimitPerMin));
      setIpAllowlistRaw(apiKey.ipAllowlist.join(', '));
      setConfirmAction(null);
      setFeedback(null);
    }
  }, [apiKey]);

  if (!apiKey) return null;

  const isRevoked = apiKey.status === 'revoked';
  const canDelete = apiKey.status === 'revoked' || apiKey.status === 'expired';

  const toggleScope = (scopeId: ApiScope) => {
    if (isRevoked) return;
    setScopes((prev) =>
      prev.includes(scopeId) ? prev.filter((item) => item !== scopeId) : [...prev, scopeId]
    );
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const parsedRate = Number(rateLimitPerMin);
    if (!Number.isInteger(parsedRate) || parsedRate < 10 || parsedRate > 100000) {
      setFeedback({ type: 'error', message: 'Rate limit must be between 10 and 100,000 req/min.' });
      return;
    }
    if (scopes.length === 0) {
      setFeedback({ type: 'error', message: 'At least one scope is required.' });
      return;
    }

    setSaving(true);
    try {
      await onUpdate(apiKey.id, {
        name: name.trim(),
        description: description.trim(),
        scopes,
        rateLimitPerMin: parsedRate,
        ipAllowlist: ipAllowlistRaw
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      });
      setFeedback({ type: 'success', message: 'Key policy updated.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to save key changes.',
      });
    } finally {
      setSaving(false);
    }
  };

  const executeLifecycleAction = async (kind: 'rotate' | 'revoke' | 'delete') => {
    setFeedback(null);
    setActionPending(kind);
    try {
      if (kind === 'rotate') {
        await onRotate(apiKey.id);
      } else if (kind === 'revoke') {
        await onRevoke(apiKey.id);
        setConfirmAction(null);
        setFeedback({ type: 'success', message: 'Key revoked immediately.' });
      } else {
        await onDelete(apiKey.id);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Action failed.',
      });
    } finally {
      setActionPending(null);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30 backdrop-blur-[1px]" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg bg-white border-l border-slate-200 h-full flex flex-col shadow-xl">
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-200">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-slate-900 truncate">{apiKey.name}</h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1">
              <span className="font-mono text-slate-700">{apiKey.prefix}...{apiKey.lastFour}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-medium ${getStatusTextClass(apiKey.status)}`}>
                {getStatusLabel(apiKey.status)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{apiKey.environment === 'live' ? 'Production' : 'Test'}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors"
            aria-label="Close inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-4 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70">
          <div className="px-4 py-3">
            <div className="text-xs text-slate-500">Requests</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {formatNumber(apiKey.requestCount)}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-xs text-slate-500">Rate limit</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {formatNumber(apiKey.rateLimitPerMin)}/m
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-xs text-slate-500">Rotations</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {apiKey.rotationCount}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-xs text-slate-500">Last used</div>
            <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
              {formatRelativeTime(apiKey.lastUsedAt)}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {feedback && (
            <div
              className={`p-3 text-sm rounded-lg border ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {feedback.message}
            </div>
          )}

          <div className="flex items-center justify-between text-xs text-slate-500 pb-4 border-b border-slate-200">
            <span>Created {formatDateShort(apiKey.createdAt)}</span>
            <span>Expires {formatDateShort(apiKey.expiresAt)}</span>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label htmlFor="edit-key-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                Key name
              </label>
              <input
                id="edit-key-name"
                type="text"
                disabled={isRevoked}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="edit-key-desc" className="block text-xs font-medium text-slate-700 mb-1.5">
                Description
              </label>
              <input
                id="edit-key-desc"
                type="text"
                disabled={isRevoked}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="edit-rate-limit" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Rate limit (req / min)
                </label>
                <input
                  id="edit-rate-limit"
                  type="number"
                  min={10}
                  max={100000}
                  disabled={isRevoked}
                  value={rateLimitPerMin}
                  onChange={(e) => setRateLimitPerMin(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label htmlFor="edit-ip-allowlist" className="block text-xs font-medium text-slate-700 mb-1.5">
                  IP allowlist
                </label>
                <input
                  id="edit-ip-allowlist"
                  type="text"
                  disabled={isRevoked}
                  value={ipAllowlistRaw}
                  onChange={(e) => setIpAllowlistRaw(e.target.value)}
                  placeholder="Unrestricted"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-2">Scopes</span>
              <div className="space-y-2">
                {API_SCOPES.map((scope) => {
                  const checked = scopes.includes(scope.id);
                  return (
                    <label
                      key={scope.id}
                      className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg border text-xs ${
                        isRevoked ? 'opacity-70 cursor-not-allowed bg-slate-50 border-slate-200' : 'cursor-pointer border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={isRevoked}
                          checked={checked}
                          onChange={() => toggleScope(scope.id)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                        />
                        <span className="font-mono text-slate-900">{scope.id}</span>
                      </div>
                      <span className="text-slate-500 shrink-0">{scope.risk}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {!isRevoked && (
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors"
                >
                  {saving ? 'Saving changes...' : 'Save policy changes'}
                </button>
              </div>
            )}
          </form>

          <div className="pt-5 border-t border-slate-200 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Credential lifecycle</h3>

            {!isRevoked && (
              <div className="p-3.5 rounded-lg border border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-900">Rotate secret key</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Issues a fresh secret and immediately invalidates the current one.
                  </div>
                </div>
                {confirmAction === 'rotate' ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmAction(null)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={actionPending === 'rotate'}
                      onClick={() => executeLifecycleAction('rotate')}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
                    >
                      {actionPending === 'rotate' ? 'Rotating...' : 'Confirm rotate'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmAction('rotate')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap shrink-0"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Rotate
                  </button>
                )}
              </div>
            )}

            {!isRevoked && (
              <div className="p-3.5 rounded-lg border border-red-200 bg-red-50/40 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-red-900">Revoke key</div>
                  <div className="text-xs text-red-700 mt-0.5">
                    Permanently blocks authentication for this credential.
                  </div>
                </div>
                {confirmAction === 'revoke' ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmAction(null)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={actionPending === 'revoke'}
                      onClick={() => executeLifecycleAction('revoke')}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md whitespace-nowrap"
                    >
                      {actionPending === 'revoke' ? 'Revoking...' : 'Confirm revoke'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmAction('revoke')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-md whitespace-nowrap shrink-0"
                  >
                    <ShieldOff className="w-3.5 h-3.5" />
                    Revoke
                  </button>
                )}
              </div>
            )}

            {canDelete && (
              <div className="p-3.5 rounded-lg border border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-900">Delete record</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Removes this revoked or expired key metadata from the vault.
                  </div>
                </div>
                {confirmAction === 'delete' ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmAction(null)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={actionPending === 'delete'}
                      onClick={() => executeLifecycleAction('delete')}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md whitespace-nowrap"
                    >
                      {actionPending === 'delete' ? 'Deleting...' : 'Delete'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmAction('delete')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-slate-300 hover:bg-red-50 rounded-md whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
