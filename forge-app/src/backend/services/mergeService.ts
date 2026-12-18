import { createHash } from 'node:crypto';
import type { IssueSpecState, JiraIssueData, MatchedDocResult } from '../../shared/types';

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Computes a deterministic SHA-256 hash over ticket content that SpecGuard reads.
 * Updating Agent Context, Remote Links, or Comments does NOT change this hash,
 * preventing infinite avi:jira:updated:issue trigger loops (NFR-03).
 */
export function computeSourceHash(issue: JiraIssueData): string {
  const payload = [
    normalizeText(issue.summary),
    normalizeText(issue.descriptionText),
    [...issue.labels].map((l) => l.toLowerCase()).sort().join(','),
    [...issue.components].map((c) => c.toLowerCase()).sort().join(','),
  ].join('\n');

  return createHash('sha256').update(payload).digest('hex');
}

/**
 * Merges incoming docs with existing state while strictly enforcing human overrides:
 * removedPageIds deny-list > MANUAL_PIN > ROVO_AUDIT > AUTO_CQL.
 */
export function mergeIssueDocs(
  incoming: MatchedDocResult[],
  existing: IssueSpecState | undefined,
  options?: { preserveRovo?: boolean }
): MatchedDocResult[] {
  const removedSet = new Set(existing?.removedPageIds ?? []);
  const pinnedSet = new Set(existing?.pinnedPageIds ?? []);
  const existingMap = new Map((existing?.docs ?? []).map((d) => [d.pageId, d]));
  const merged = new Map<string, MatchedDocResult>();

  for (const doc of incoming) {
    if (removedSet.has(doc.pageId)) {
      continue;
    }

    const prev = existingMap.get(doc.pageId);
    if (
      options?.preserveRovo &&
      prev &&
      prev.source === 'ROVO_AUDIT' &&
      doc.source === 'AUTO_CQL'
    ) {
      merged.set(doc.pageId, prev);
      continue;
    }

    if (pinnedSet.has(doc.pageId)) {
      merged.set(doc.pageId, {
        ...doc,
        source: 'MANUAL_PIN',
        confidence: Math.max(doc.confidence, prev?.confidence ?? 100),
      });
    } else {
      merged.set(doc.pageId, doc);
    }
  }

  // Retain manually pinned docs even if they did not appear in the latest CQL/BM25 top results
  for (const pinnedId of pinnedSet) {
    if (removedSet.has(pinnedId) || merged.has(pinnedId)) {
      continue;
    }
    const prev = existingMap.get(pinnedId);
    if (prev) {
      merged.set(pinnedId, { ...prev, source: 'MANUAL_PIN' });
    }
  }

  return Array.from(merged.values()).sort((a, b) => b.confidence - a.confidence);
}
