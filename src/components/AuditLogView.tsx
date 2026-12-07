import { useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import type { AuditLogEntry } from '../types/apiKeys';
import { formatTimestamp } from '../utils/formatters';

interface AuditLogViewProps {
  logs: AuditLogEntry[];
  loading: boolean;
  onRefresh: () => void;
}

export function AuditLogView({ logs, loading, onRefresh }: AuditLogViewProps) {
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'success' | 'denied'>('all');
  const [query, setQuery] = useState('');

  const normalized = query.trim().toLowerCase();
  const filtered = logs.filter((entry) => {
    if (outcomeFilter !== 'all' && entry.outcome !== outcomeFilter) return false;
    if (normalized) {
      const hit =
        entry.keyName.toLowerCase().includes(normalized) ||
        entry.keyPrefix.toLowerCase().includes(normalized) ||
        entry.event.toLowerCase().includes(normalized) ||
        entry.ipAddress.toLowerCase().includes(normalized) ||
        entry.detail.toLowerCase().includes(normalized);
      if (!hit) return false;
    }
    return true;
  });

  return (
    <div className="bg-white border border-[#BFDBFE] rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#DBEAFE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#3B6EA5] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by key, event, IP, or detail..."
            className="w-full pl-9 pr-3.5 py-2 text-sm bg-[#F4F9FF] border border-[#BFDBFE] text-[#0F3D7A] placeholder:text-[#6B8BB2] rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#81D4FA] focus:border-[#1976D2]"
          />
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#EFF6FF] border border-[#DBEAFE] rounded-lg">
            {(['all', 'success', 'denied'] as const).map((outcome) => (
              <button
                key={outcome}
                type="button"
                onClick={() => setOutcomeFilter(outcome)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  outcomeFilter === outcome
                    ? 'bg-[#1976D2] text-white shadow-xs'
                    : 'text-[#1E3A5F] hover:text-[#1565C0]'
                }`}
              >
                {outcome === 'all' ? 'All events' : outcome === 'success' ? 'Verified' : 'Denied'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1565C0] bg-white border border-[#BFDBFE] rounded-lg hover:bg-[#EFF6FF] transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="px-6 py-16 text-center text-sm text-[#4A6B94]">
          No audit events match your filter.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#BFDBFE] bg-[#EFF6FF] text-xs font-medium text-[#1565C0]">
                <th className="py-3 pl-6 pr-4">Timestamp</th>
                <th className="py-3 px-4">Event</th>
                <th className="py-3 px-4">Credential</th>
                <th className="py-3 px-4">IP Address</th>
                <th className="py-3 px-4 text-right">Status</th>
                <th className="py-3 pl-4 pr-6">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DBEAFE] text-sm">
              {filtered.map((entry) => (
                <tr key={entry.id} className="hover:bg-[#EFF6FF]/60 transition-colors">
                  <td className="py-3 pl-6 pr-4 text-xs font-mono tabular-nums text-[#1E3A5F] whitespace-nowrap">
                    {formatTimestamp(entry.timestamp)}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-[#0F3D7A] whitespace-nowrap">
                    {entry.event}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className="font-medium text-[#0F3D7A]">{entry.keyName}</span>
                    <span className="text-[#93C5FD] mx-1.5" aria-hidden="true">·</span>
                    <span className="font-mono text-xs text-[#4A6B94]">{entry.keyPrefix}</span>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#1E3A5F] whitespace-nowrap">
                    {entry.ipAddress}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                    <span className={entry.outcome === 'success' ? 'text-[#16A34A] font-medium' : 'text-[#DC2626] font-medium'}>
                      {entry.statusCode} {entry.outcome === 'success' ? 'OK' : 'Denied'}
                    </span>
                  </td>
                  <td className="py-3 pl-4 pr-6 text-xs text-[#1E3A5F]">
                    {entry.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
