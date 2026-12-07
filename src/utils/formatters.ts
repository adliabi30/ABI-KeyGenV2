import type { KeyStatus } from '../types/apiKeys';

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Never';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (diffMs < 0) return 'Just now';
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDateShort(iso);
}

export function formatDateShort(iso: string | null): string {
  if (!iso) return 'Never expires';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(iso));
}

export function formatTimestamp(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

export function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}

export function getStatusLabel(status: KeyStatus): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'expiring_soon':
      return 'Expiring soon';
    case 'expired':
      return 'Expired';
    case 'revoked':
      return 'Revoked';
  }
}

export function getStatusTextClass(status: KeyStatus): string {
  switch (status) {
    case 'active':
      return 'text-[#16A34A]';
    case 'expiring_soon':
      return 'text-[#D97706]';
    case 'expired':
      return 'text-slate-500';
    case 'revoked':
      return 'text-[#DC2626]';
  }
}
