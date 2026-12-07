import { KeyRound, Search, SlidersHorizontal } from 'lucide-react';
import type { ApiKeyRecord, KeyEnvironment, KeyStatus } from '../types/apiKeys';
import {
  formatDateShort,
  formatNumber,
  formatRelativeTime,
  getStatusLabel,
  getStatusTextClass,
} from '../utils/formatters';

interface KeysTableViewProps {
  keys: ApiKeyRecord[];
  loading: boolean;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  envFilter: 'all' | KeyEnvironment;
  onEnvFilterChange: (value: 'all' | KeyEnvironment) => void;
  statusFilter: 'all' | KeyStatus;
  onStatusFilterChange: (value: 'all' | KeyStatus) => void;
  onSelectKey: (key: ApiKeyRecord) => void;
  onOpenCreate: () => void;
}

export function KeysTableView({
  keys,
  loading,
  searchQuery,
  onSearchChange,
  envFilter,
  onEnvFilterChange,
  statusFilter,
  onStatusFilterChange,
  onSelectKey,
  onOpenCreate,
}: KeysTableViewProps) {
  const activeCount = keys.filter((k) => k.status === 'active' || k.status === 'expiring_soon').length;
  const expiringCount = keys.filter((k) => k.status === 'expiring_soon').length;
  const totalRequests = keys.reduce((sum, k) => sum + k.requestCount, 0);
  const inactiveCount = keys.filter((k) => k.status === 'revoked' || k.status === 'expired').length;

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredKeys = keys.filter((item) => {
    if (envFilter !== 'all' && item.environment !== envFilter) return false;
    if (statusFilter !== 'all' && item.status !== statusFilter) return false;
    if (normalizedQuery) {
      const matchesName = item.name.toLowerCase().includes(normalizedQuery);
      const matchesPrefix = `${item.prefix}...${item.lastFour}`.toLowerCase().includes(normalizedQuery);
      const matchesScope = item.scopes.some((s) => s.toLowerCase().includes(normalizedQuery));
      if (!matchesName && !matchesPrefix && !matchesScope) return false;
    }
    return true;
  });

  const hasFilters = Boolean(normalizedQuery) || envFilter !== 'all' || statusFilter !== 'all';

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#BFDBFE] rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#DBEAFE]">
        <div className="px-6 py-4">
          <div className="text-xs font-medium text-[#3B6EA5]">Active keys</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F3D7A] mt-1">
            {activeCount}
          </div>
          <div className="text-xs text-[#4A6B94] mt-1">
            Production and test credentials
          </div>
        </div>
        <div className={`px-6 py-4 ${expiringCount > 0 ? 'bg-[#FFF8E1]' : ''}`}>
          <div className="flex items-center gap-2 text-xs font-medium text-[#3B6EA5]">
            {expiringCount > 0 && <span className="w-2 h-2 rounded-xs bg-[#FFC107] shrink-0" aria-hidden="true" />}
            <span>Expiring within 14 days</span>
          </div>
          <div className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${expiringCount > 0 ? 'text-[#B45309]' : 'text-[#0F3D7A]'}`}>
            {expiringCount}
          </div>
          <div className="text-xs text-[#4A6B94] mt-1">
            {expiringCount > 0 ? 'Scheduled for rotation' : 'No urgent expirations'}
          </div>
        </div>
        <div className="px-6 py-4">
          <div className="text-xs font-medium text-[#3B6EA5]">Verified requests</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F3D7A] mt-1">
            {formatNumber(totalRequests)}
          </div>
          <div className="text-xs text-[#4A6B94] mt-1">
            Across all issued keys
          </div>
        </div>
        <div className="px-6 py-4">
          <div className="text-xs font-medium text-[#3B6EA5]">Revoked or expired</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#0F3D7A] mt-1">
            {inactiveCount}
          </div>
          <div className="text-xs text-[#4A6B94] mt-1">
            Retained for audit history
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#BFDBFE] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DBEAFE] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#3B6EA5] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search by key name, prefix, or scope..."
              className="w-full pl-9 pr-3.5 py-2 text-sm bg-[#F4F9FF] border border-[#BFDBFE] text-[#0F3D7A] placeholder:text-[#6B8BB2] rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#81D4FA] focus:border-[#1976D2]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#EFF6FF] border border-[#DBEAFE] rounded-lg">
              {(['all', 'live', 'test'] as const).map((env) => (
                <button
                  key={env}
                  type="button"
                  onClick={() => onEnvFilterChange(env)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    envFilter === env
                      ? 'bg-[#1976D2] text-white shadow-xs'
                      : 'text-[#1E3A5F] hover:text-[#1565C0]'
                  }`}
                >
                  {env === 'all' ? 'All environments' : env === 'live' ? 'Production' : 'Test'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#EFF6FF] border border-[#DBEAFE] rounded-lg">
              {(['all', 'active', 'revoked', 'expired'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => onStatusFilterChange(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === st
                      ? 'bg-[#1976D2] text-white shadow-xs'
                      : 'text-[#1E3A5F] hover:text-[#1565C0]'
                  }`}
                >
                  {st === 'all' ? 'All statuses' : st.charAt(0).toUpperCase() + st.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="divide-y divide-[#DBEAFE]">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="px-6 py-4 flex items-center justify-between gap-4 animate-pulse">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-48 bg-[#EFF6FF] rounded" />
                  <div className="h-3 w-32 bg-[#EFF6FF]/80 rounded" />
                </div>
                <div className="h-4 w-24 bg-[#EFF6FF]/80 rounded" />
                <div className="h-4 w-20 bg-[#EFF6FF]/80 rounded" />
                <div className="h-4 w-16 bg-[#EFF6FF]/80 rounded" />
              </div>
            ))}
          </div>
        ) : filteredKeys.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <div className="w-11 h-11 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] flex items-center justify-center mx-auto text-[#1976D2]">
              {hasFilters ? <SlidersHorizontal className="w-5 h-5" /> : <KeyRound className="w-5 h-5" />}
            </div>
            <h3 className="text-base font-semibold text-[#0F3D7A] mt-4">
              {hasFilters ? 'No matching API keys' : 'No API keys in this vault'}
            </h3>
            <p className="text-sm text-[#4A6B94] max-w-md mx-auto mt-1">
              {hasFilters
                ? 'Adjust your search query or environment filters to locate a credential.'
                : 'Create your first cryptographic API key with scoped permissions and rate limits.'}
            </p>
            <div className="mt-5">
              {hasFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    onSearchChange('');
                    onEnvFilterChange('all');
                    onStatusFilterChange('all');
                  }}
                  className="px-4 py-2 text-sm font-semibold text-[#0F3D7A] bg-[#FFC107] hover:bg-[#FFA000] rounded-lg transition-colors whitespace-nowrap"
                >
                  Clear filters
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenCreate}
                  className="px-4 py-2 text-sm font-semibold text-white bg-[#1976D2] hover:bg-[#1565C0] rounded-lg transition-colors whitespace-nowrap"
                >
                  Buat Kunci Baru
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#BFDBFE] bg-[#EFF6FF] text-xs font-medium text-[#1565C0]">
                  <th className="py-3 pl-6 pr-4">Credential</th>
                  <th className="py-3 px-4">Environment</th>
                  <th className="py-3 px-4">Scopes</th>
                  <th className="py-3 px-4">Last used</th>
                  <th className="py-3 px-4 text-right">Requests</th>
                  <th className="py-3 px-4">Expires</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 pl-4 pr-6 text-right">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DBEAFE] text-sm">
                {filteredKeys.map((item) => {
                  const primaryScope = item.scopes[0] ?? 'none';
                  const extraScopes = item.scopes.length - 1;

                  return (
                    <tr
                      key={item.id}
                      onClick={() => onSelectKey(item)}
                      className="hover:bg-[#EFF6FF]/70 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 pl-6 pr-4">
                        <div className="font-medium text-[#0F3D7A]">{item.name}</div>
                        <div className="text-xs font-mono text-[#4A6B94] mt-0.5 tabular-nums">
                          {item.prefix}...{item.lastFour}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-[#1E3A5F] whitespace-nowrap">
                        {item.environment === 'live' ? 'Production' : 'Test'}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="font-mono text-xs text-[#1E3A5F]">{primaryScope}</span>
                        {extraScopes > 0 && (
                          <span className="text-xs text-[#1976D2] font-mono font-medium ml-1.5">+{extraScopes}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#4A6B94] whitespace-nowrap">
                        {formatRelativeTime(item.lastUsedAt)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#0F3D7A] whitespace-nowrap">
                        {formatNumber(item.requestCount)}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#4A6B94] whitespace-nowrap">
                        {formatDateShort(item.expiresAt)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`text-xs font-medium ${getStatusTextClass(item.status)}`}>
                          {getStatusLabel(item.status)}
                        </span>
                      </td>
                      <td className="py-3.5 pl-4 pr-6 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectKey(item);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-[#0F3D7A] bg-[#FFC107] hover:bg-[#FFA000] rounded-md transition-colors whitespace-nowrap"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
