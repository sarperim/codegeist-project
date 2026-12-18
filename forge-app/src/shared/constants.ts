import type { DocType } from './types';

export const DEFAULT_LABELS: string[] = [
  'adr',
  'rfc',
  'prd',
  'ba-spec',
  'architecture',
  'design-doc',
  'security-policy',
];

export interface LabelPreset {
  id: string;
  label: string;
  labels: string[];
}

export const LABEL_PRESETS: LabelPreset[] = [
  {
    id: 'all',
    label: 'All Engineering & Product (Default)',
    labels: [
      'adr',
      'rfc',
      'prd',
      'ba-spec',
      'architecture',
      'design-doc',
      'security-policy',
    ],
  },
  {
    id: 'software',
    label: 'Software Engineering',
    labels: ['adr', 'rfc', 'design-doc', 'architecture', 'tech-spec'],
  },
  {
    id: 'product',
    label: 'Product & BA',
    labels: [
      'prd',
      'ba-spec',
      'functional-spec',
      'requirements',
      'acceptance-criteria',
    ],
  },
  {
    id: 'security',
    label: 'Security & Compliance',
    labels: ['security-policy', 'compliance', 'audit', 'soc2', 'privacy'],
  },
];

export const SPECGUARD_MCP_URL =
  'https://mcp.atlassian.com/forge/287a1a84-bf5e-4270-a482-bfdb508bed49';
export const ATLASSIAN_MCP_URL = 'https://mcp.atlassian.com/v2/mcp';
export const DEFAULT_MIN_CONFIDENCE = 45;
export const DEFAULT_AUTO_SYNC = true;
export const DEFAULT_COMMENT_FALLBACK = true;

export const MANAGED_MARKER = 'Managed by SpecGuard';
export const LEGACY_MANAGED_MARKER = 'SPECGUARD:MANAGED:v1';
export const MANAGED_COMMENT_HTML_MARKER = `<!-- ${LEGACY_MANAGED_MARKER} -->`;
export const MANAGED_COMMENT_FOOTER = '*Managed by SpecGuard · Do not edit manually*';
export const REMOTELINK_PREFIX = 'specguard:confluence:';

export function formatDocTypeLabel(docType: DocType): string {
  switch (docType) {
    case 'BA_SPEC':
      return 'BA Spec';
    case 'ARCHITECTURE':
      return 'Architecture';
    case 'SECURITY':
      return 'Security';
    default:
      return 'ADR';
  }
}
export const MAX_CANDIDATES = 25;

export const MAX_RULES_PER_DOC = 15;
export const MAX_CHECKS_PER_DOC = 30;
export const MAX_RULE_LENGTH = 220;
export const MAX_PLAIN_TEXT_CHARS = 20000;
export const MAX_ROVO_EXCERPT_CHARS = 2000;
export const DEFAULT_WAIVER_EXPIRY_DAYS = 14;
export const SPECGUARD_ISSUE_PROPERTY_KEY = 'specguard';

export const HIGH_RISK_KEYWORDS = [
  'auth',
  'oauth',
  'payment',
  'billing',
  'pii',
  'webhook',
  'crypto',
  'migration',
  'token',
  'secret',
  'password',
  'encryption',
  'rbac',
  'gdpr',
  'soc2',
] as const;

export const STOP_WORDS = new Set<string>([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'does',
  'for', 'from', 'has', 'have', 'if', 'in', 'into', 'is', 'it', 'its',
  'may', 'more', 'must', 'no', 'not', 'of', 'on', 'or', 'our', 'out',
  'should', 'so', 'such', 'that', 'the', 'their', 'then', 'there',
  'these', 'they', 'this', 'to', 'use', 'using', 'via', 'was', 'we',
  'were', 'when', 'where', 'which', 'while', 'who', 'will', 'with',
  'would', 'you', 'your',
]);
