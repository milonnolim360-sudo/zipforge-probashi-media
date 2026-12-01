import type { Timestamp } from 'firebase/firestore';

export function formatRelativeTime(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toMillis !== 'function') {
    return 'Just now';
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - ts.toMillis()) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d`;
  return new Date(ts.toMillis()).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function getChatId(uid1: string, uid2: string): string {
  return uid1 < uid2 ? `${uid1}_${uid2}` : `${uid2}_${uid1}`;
}

export function clampStr(val: string, max: number): string {
  return val.trim().slice(0, max);
}
