import React from 'react';
import type { DocType } from '../../../../src/shared/types';
import type { Level } from '../lib/health';

export function Mark({ level }: { level: Level }) {
  return (
    <span className={`sg-mark ${level}`} aria-hidden="true">
      {level === 'ok' ? '✓' : '!'}
    </span>
  );
}

export function Tag({ level, children }: { level: Level | 'neutral'; children: React.ReactNode }) {
  if (!children) return null;
  return <span className={`sg-tag ${level}`}>{children}</span>;
}

export const LEVEL_LABEL: Record<Level, string> = {
  block: 'Blocking',
  warn: 'Needs review',
  ok: 'Healthy',
};

export function formatDocType(docType: DocType): string {
  switch (docType) {
    case 'BA_SPEC':
      return 'BA spec';
    case 'ARCHITECTURE':
      return 'Architecture';
    case 'SECURITY':
      return 'Security';
    default:
      return 'ADR';
  }
}

export function specCode(title: string): string {
  const head = title.split(':')[0]?.trim() ?? title;
  return head.length <= 14 ? head : '';
}

export function specName(title: string): string {
  const idx = title.indexOf(':');
  return idx > 0 && idx <= 14 ? title.slice(idx + 1).trim() : title;
}

export function shortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function relativeTime(iso?: string): string {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff)) return '';
  const min = Math.round(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function ShieldLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2.5 4 5.5v6c0 4.6 3.3 8.6 8 10 4.7-1.4 8-5.4 8-10v-6l-8-3Z"
        fill="currentColor"
      />
      <path
        d="m8.5 12 2.4 2.4 4.6-4.8"
        stroke="var(--sg-surface)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function SparkIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--sg-brand)" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
    </svg>
  );
}

export function RefreshIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
    </svg>
  );
}

export function BusyButton({
  busy,
  className = 'sg-btn',
  onClick,
  children,
  label,
}: {
  busy: boolean;
  className?: string;
  onClick: () => void;
  children: React.ReactNode;
  label?: string;
}) {
  return (
    <button
      type="button"
      className={className}
      aria-busy={busy}
      aria-label={label}
      onClick={() => {
        if (!busy) onClick();
      }}
    >
      {children}
    </button>
  );
}
