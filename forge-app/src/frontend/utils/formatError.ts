export function formatUiError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw.trim()) {
    return fallback;
  }

  // Strip trailing JSON blobs often appended by REST/Forge wrappers
  const withoutJson = raw.replace(/:\s*\{[\s\S]*\}$/, '').trim();
  const clean = withoutJson
    .replace(/^Error:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) {
    return fallback;
  }
  return clean.length > 220 ? `${clean.slice(0, 217)}...` : clean;
}
