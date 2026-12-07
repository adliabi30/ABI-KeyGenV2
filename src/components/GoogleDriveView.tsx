import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ExternalLink,
  FileCode2,
  Folder,
  LogOut,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from '../lib/googleAuth';
import {
  deleteDriveFile,
  DriveAuthError,
  listDriveFiles,
  readDriveFileContent,
  updateDriveFileContent,
  uploadDriveJsonFile,
  type DriveFileItem,
} from '../lib/googleDrive';
import type { ApiKeyRecord, AuditLogEntry } from '../types/apiKeys';
import { formatTimestamp } from '../utils/formatters';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleDriveViewProps {
  keys: ApiKeyRecord[];
  logs: AuditLogEntry[];
}

type PendingMutation =
  | { type: 'delete'; file: DriveFileItem }
  | { type: 'overwrite'; file: DriveFileItem; nextContent: string }
  | { type: 'backup'; fileName: string };

function formatFileSize(sizeStr?: string): string {
  if (!sizeStr) return '—';
  const bytes = Number(sizeStr);
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatMimeLabel(mimeType: string): string {
  if (mimeType === 'application/vnd.google-apps.folder') return 'Folder';
  if (mimeType === 'application/vnd.google-apps.document') return 'Google Doc';
  if (mimeType === 'application/vnd.google-apps.spreadsheet') return 'Google Sheet';
  if (mimeType === 'application/vnd.google-apps.presentation') return 'Google Slides';
  if (mimeType === 'application/json') return 'JSON';
  if (mimeType.startsWith('text/')) return 'Text';
  if (mimeType === 'application/pdf') return 'PDF';
  return 'File';
}

function isEditableTextFile(mimeType: string): boolean {
  return (
    mimeType === 'application/json' ||
    mimeType.startsWith('text/') ||
    mimeType === 'application/javascript' ||
    mimeType === 'application/xml'
  );
}

export function GoogleDriveView({ keys, logs }: GoogleDriveViewProps) {
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [inspectFile, setInspectFile] = useState<DriveFileItem | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [loadingContent, setLoadingContent] = useState(false);
  const [pendingMutation, setPendingMutation] = useState<PendingMutation | null>(null);
  const [mutating, setMutating] = useState(false);

  const loadFiles = useCallback(async (query = '') => {
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setLoadingFiles(true);
    setError(null);
    try {
      const items = await listDriveFiles(token, query);
      setFiles(items);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearAccessToken();
        setNeedsAuth(true);
      }
      setError(err instanceof Error ? err.message : 'Unable to load Google Drive files.');
    } finally {
      setLoadingFiles(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (authedUser) => {
        setUser(authedUser);
        setNeedsAuth(false);
        void loadFiles();
      },
      () => {
        setNeedsAuth(true);
      }
    );
    return () => unsubscribe();
  }, [loadFiles]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setError(null);
    setNotice(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setNeedsAuth(false);
      await loadFiles(searchQuery);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setUser(null);
    setFiles([]);
    setInspectFile(null);
    setNeedsAuth(true);
    setNotice(null);
    setError(null);
  };

  const handleSearchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await loadFiles(searchQuery);
  };

  const handleOpenInspector = async (file: DriveFileItem) => {
    const token = await getAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setInspectFile(file);
    setFileContent('');
    setError(null);

    if (!isEditableTextFile(file.mimeType)) {
      return;
    }

    setLoadingContent(true);
    try {
      const content = await readDriveFileContent(token, file.id);
      setFileContent(content);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearAccessToken();
        setNeedsAuth(true);
      }
      setError(err instanceof Error ? err.message : 'Failed to read file contents.');
    } finally {
      setLoadingContent(false);
    }
  };

  const confirmMutation = async () => {
    if (!pendingMutation) return;
    const token = await getAccessToken();
    if (!token) {
      setPendingMutation(null);
      setNeedsAuth(true);
      return;
    }

    setMutating(true);
    setError(null);
    setNotice(null);

    try {
      if (pendingMutation.type === 'delete') {
        await deleteDriveFile(token, pendingMutation.file.id);
        setFiles((prev) => prev.filter((f) => f.id !== pendingMutation.file.id));
        if (inspectFile?.id === pendingMutation.file.id) {
          setInspectFile(null);
        }
        setNotice(`Deleted "${pendingMutation.file.name}" from Google Drive.`);
      } else if (pendingMutation.type === 'overwrite') {
        const updated = await updateDriveFileContent(
          token,
          pendingMutation.file.id,
          pendingMutation.nextContent,
          pendingMutation.file.mimeType || 'application/json'
        );
        setFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
        setInspectFile(updated);
        setNotice(`Updated "${updated.name}" in Google Drive.`);
      } else if (pendingMutation.type === 'backup') {
        const snapshot = {
          exportedAt: new Date().toISOString(),
          source: 'ABI-KeyGen',
          note: 'Metadata snapshot only. Raw API key secrets and cryptographic hashes are never exported.',
          keys: keys.map((k) => ({
            id: k.id,
            name: k.name,
            environment: k.environment,
            prefix: `${k.prefix}...${k.lastFour}`,
            scopes: k.scopes,
            rateLimitPerMin: k.rateLimitPerMin,
            ipAllowlist: k.ipAllowlist,
            status: k.status,
            createdAt: k.createdAt,
            expiresAt: k.expiresAt,
            lastUsedAt: k.lastUsedAt,
            requestCount: k.requestCount,
          })),
          recentAuditLogs: logs.slice(0, 50),
        };
        const created = await uploadDriveJsonFile(token, pendingMutation.fileName, snapshot);
        setFiles((prev) => [created, ...prev]);
        setNotice(`Saved vault metadata backup "${created.name}" to Google Drive.`);
      }
      setPendingMutation(null);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearAccessToken();
        setNeedsAuth(true);
      }
      setError(err instanceof Error ? err.message : 'Google Drive operation failed.');
      setPendingMutation(null);
    } finally {
      setMutating(false);
    }
  };

  if (needsAuth) {
    return (
      <div className="bg-white border border-[#BFDBFE] rounded-xl p-8 max-w-2xl">
        <h2 className="text-lg font-semibold text-[#0F3D7A]">Connect Google Drive</h2>
        <p className="text-sm text-[#1E3A5F] mt-2 leading-relaxed">
          Sign in with your Google account to browse Drive files, back up non-sensitive ABI-KeyGen credential metadata and audit logs, and inspect or manage JSON configuration files directly from your workspace.
        </p>

        {error && (
          <div className="mt-4 p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
            {error}
          </div>
        )}

        <div className="mt-6">
          <GoogleSignInButton onClick={() => void handleLogin()} loading={isLoggingIn} />
        </div>
      </div>
    );
  }

  const defaultBackupName = `abi-keygen-vault-backup-${new Date().toISOString().slice(0, 10)}.json`;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#BFDBFE] rounded-xl px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-sm">
          <span className="font-medium text-[#0F3D7A]">{user?.displayName || 'Google Drive connected'}</span>
          {user?.email && (
            <>
              <span className="text-[#93C5FD] mx-2" aria-hidden="true">·</span>
              <span className="text-[#4A6B94]">{user.email}</span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setPendingMutation({ type: 'backup', fileName: defaultBackupName })}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-[#1976D2] hover:bg-[#1565C0] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            Backup vault metadata to Drive
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1565C0] bg-white border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Disconnect
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl">
          {error}
        </div>
      )}

      {notice && (
        <div className="p-3.5 text-sm text-[#0F3D7A] bg-[#EFF6FF] border border-[#1976D2]/40 rounded-xl">
          {notice}
        </div>
      )}

      <div className="bg-white border border-[#BFDBFE] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DBEAFE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <form onSubmit={handleSearchSubmit} className="relative flex-1 max-w-md flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#3B6EA5] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Drive files by name..."
                className="w-full pl-9 pr-3.5 py-2 text-sm bg-[#F4F9FF] border border-[#BFDBFE] text-[#0F3D7A] placeholder:text-[#6B8BB2] rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#81D4FA] focus:border-[#1976D2]"
              />
            </div>
            <button
              type="submit"
              className="px-3.5 py-2 text-xs font-semibold text-[#0F3D7A] bg-[#FFC107] hover:bg-[#FFA000] rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              Search
            </button>
          </form>

          <button
            type="button"
            onClick={() => void loadFiles(searchQuery)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1565C0] bg-white border border-[#BFDBFE] rounded-lg hover:bg-[#EFF6FF] transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {loadingFiles ? (
          <div className="divide-y divide-[#DBEAFE]">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="px-6 py-4 flex items-center justify-between gap-4 animate-pulse">
                <div className="h-4 w-56 bg-[#EFF6FF] rounded" />
                <div className="h-4 w-24 bg-[#EFF6FF]/80 rounded" />
              </div>
            ))}
          </div>
        ) : files.length === 0 ? (
          <div className="px-6 py-14 text-center text-sm text-[#4A6B94]">
            No Google Drive files matched your query.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#BFDBFE] bg-[#EFF6FF] text-xs font-medium text-[#1565C0]">
                  <th className="py-3 pl-6 pr-4">File name</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Modified</th>
                  <th className="py-3 px-4 text-right">Size</th>
                  <th className="py-3 pl-4 pr-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DBEAFE] text-sm">
                {files.map((file) => {
                  const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
                  return (
                    <tr key={file.id} className="hover:bg-[#EFF6FF]/70 transition-colors">
                      <td className="py-3.5 pl-6 pr-4">
                        <div className="flex items-center gap-2.5">
                          {isFolder ? (
                            <Folder className="w-4 h-4 text-[#FFA000] shrink-0" />
                          ) : (
                            <FileCode2 className="w-4 h-4 text-[#1976D2] shrink-0" />
                          )}
                          <span className="font-medium text-[#0F3D7A] truncate max-w-md">{file.name}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#1E3A5F] whitespace-nowrap">
                        {formatMimeLabel(file.mimeType)}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#4A6B94] whitespace-nowrap">
                        {file.modifiedTime ? formatTimestamp(file.modifiedTime) : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-right text-xs font-mono tabular-nums text-[#1E3A5F] whitespace-nowrap">
                        {formatFileSize(file.size)}
                      </td>
                      <td className="py-3.5 pl-4 pr-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {isEditableTextFile(file.mimeType) && (
                            <button
                              type="button"
                              onClick={() => void handleOpenInspector(file)}
                              className="text-xs font-semibold text-[#1976D2] hover:text-[#1565C0] hover:underline underline-offset-2"
                            >
                              View / Edit
                            </button>
                          )}
                          {file.webViewLink && (
                            <a
                              href={file.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A5F] hover:text-[#0F3D7A]"
                            >
                              Open
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => setPendingMutation({ type: 'delete', file })}
                            className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-800"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {inspectFile && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#0F3D7A]/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl bg-white border border-[#BFDBFE] rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-6 py-4 border-b border-[#DBEAFE] bg-[#F4F9FF] flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-[#0F3D7A] truncate">{inspectFile.name}</h3>
                <p className="text-xs text-[#3B6EA5] mt-0.5">{formatMimeLabel(inspectFile.mimeType)}</p>
              </div>
              <button
                type="button"
                onClick={() => setInspectFile(null)}
                className="p-2 text-[#3B6EA5] hover:text-[#0F3D7A] rounded-lg hover:bg-[#DBEAFE]/60"
                aria-label="Close file editor"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 flex-1 overflow-y-auto">
              {loadingContent ? (
                <div className="py-12 text-center text-sm text-[#4A6B94]">Loading file content...</div>
              ) : (
                <textarea
                  value={fileContent}
                  onChange={(e) => setFileContent(e.target.value)}
                  rows={14}
                  className="w-full p-4 text-xs font-mono bg-[#0F3D7A] text-white rounded-lg border border-[#1976D2] focus:outline-none focus:ring-2 focus:ring-[#81D4FA]"
                />
              )}
            </div>

            <div className="px-6 py-4 border-t border-[#DBEAFE] flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setInspectFile(null)}
                className="px-4 py-2 text-sm font-medium text-[#1565C0] bg-white border border-[#BFDBFE] rounded-lg hover:bg-[#EFF6FF]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={loadingContent}
                onClick={() =>
                  setPendingMutation({
                    type: 'overwrite',
                    file: inspectFile,
                    nextContent: fileContent,
                  })
                }
                className="px-4 py-2 text-sm font-semibold text-white bg-[#1976D2] hover:bg-[#1565C0] disabled:opacity-60 rounded-lg"
              >
                Save changes to Drive
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingMutation && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F3D7A]/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-confirm-title"
        >
          <div className="w-full max-w-md bg-white border border-[#BFDBFE] rounded-xl shadow-xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  pendingMutation.type === 'delete' ? 'text-red-600' : 'text-[#FFA000]'
                }`}
              />
              <div>
                <h3 id="drive-confirm-title" className="text-base font-semibold text-[#0F3D7A]">
                  {pendingMutation.type === 'delete' && 'Delete file from Google Drive?'}
                  {pendingMutation.type === 'overwrite' && 'Overwrite Google Drive file?'}
                  {pendingMutation.type === 'backup' && 'Save vault metadata backup to Google Drive?'}
                </h3>
                <p className="text-sm text-[#1E3A5F] mt-1.5 leading-relaxed">
                  {pendingMutation.type === 'delete' &&
                    `Are you sure you want to permanently delete "${pendingMutation.file.name}" from your Google Drive? This action cannot be undone.`}
                  {pendingMutation.type === 'overwrite' &&
                    `This will overwrite the contents of "${pendingMutation.file.name}" in your Google Drive with your edited text.`}
                  {pendingMutation.type === 'backup' &&
                    `This will create "${pendingMutation.fileName}" in your Google Drive containing your API key metadata, scopes, and recent audit log entries (no raw secrets or hashes).`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={mutating}
                onClick={() => setPendingMutation(null)}
                className="px-4 py-2 text-sm font-medium text-[#1565C0] bg-white border border-[#BFDBFE] rounded-lg hover:bg-[#EFF6FF] whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutating}
                onClick={() => void confirmMutation()}
                className={`px-4 py-2 text-sm font-semibold rounded-lg whitespace-nowrap ${
                  pendingMutation.type === 'delete'
                    ? 'bg-red-600 hover:bg-red-700 text-white'
                    : 'bg-[#1976D2] hover:bg-[#1565C0] text-white'
                } disabled:opacity-60`}
              >
                {mutating
                  ? 'Applying...'
                  : pendingMutation.type === 'delete'
                    ? 'Confirm delete'
                    : pendingMutation.type === 'overwrite'
                      ? 'Confirm overwrite'
                      : 'Confirm backup'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
