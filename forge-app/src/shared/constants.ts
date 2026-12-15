export const DEFAULT_LABELS: string[] = ['adr', 'ba-spec', 'architecture'];
export const DEFAULT_MIN_CONFIDENCE = 45;
export const DEFAULT_AUTO_SYNC = true;
export const DEFAULT_COMMENT_FALLBACK = true;

export const MANAGED_MARKER = 'SPECGUARD:MANAGED:v1';
export const MANAGED_COMMENT_HTML_MARKER = `<!-- ${MANAGED_MARKER} -->`;
export const REMOTELINK_PREFIX = 'specguard:confluence:';
export const MAX_CANDIDATES = 25;

export const MAX_RULES_PER_DOC = 5;
export const MAX_CHECKS_PER_DOC = 10;
export const MAX_RULE_LENGTH = 220;
export const MAX_PLAIN_TEXT_CHARS = 20000;
export const MAX_ROVO_EXCERPT_CHARS = 2000;

export const STOP_WORDS = new Set<string>([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'does',
  'for', 'from', 'has', 'have', 'if', 'in', 'into', 'is', 'it', 'its',
  'may', 'more', 'must', 'no', 'not', 'of', 'on', 'or', 'our', 'out',
  'should', 'so', 'such', 'that', 'the', 'their', 'then', 'there',
  'these', 'they', 'this', 'to', 'use', 'using', 'via', 'was', 'we',
  'were', 'when', 'where', 'which', 'while', 'who', 'will', 'with',
  'would', 'you', 'your',
]);
