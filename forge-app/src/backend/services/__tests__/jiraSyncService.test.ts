import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REMOTELINK_PREFIX } from '../../../shared/constants';
import type { IssueSpecState, MatchedDocResult, ProjectSettings } from '../../../shared/types';

vi.mock('../jiraApiService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../jiraApiService')>();
  return {
    ...actual,
    getRemoteLinks: vi.fn(),
    upsertRemoteLink: vi.fn(),
    deleteRemoteLinkByGlobalId: vi.fn(),
    updateCustomField: vi.fn(),
    upsertManagedComment: vi.fn(),
    setIssueEntityProperty: vi.fn(),
  };
});

import {
  buildRemoteLinkTitle,
  deleteRemoteLinkByGlobalId,
  getRemoteLinks,
  setIssueEntityProperty,
  updateCustomField,
  upsertManagedComment,
  upsertRemoteLink,
  type JiraRemoteLink,
} from '../jiraApiService';
import { syncIssueToJira } from '../jiraSyncService';

function makeDoc(pageId: string, overrides: Partial<MatchedDocResult> = {}): MatchedDocResult {
  return {
    pageId,
    title: `ADR-${pageId}`,
    spaceKey: 'ENG',
    url: `https://example.atlassian.net/wiki/spaces/ENG/pages/${pageId}`,
    docType: 'ADR',
    lifecycleStatus: 'ACTIVE',
    confidence: 90,
    source: 'AUTO_CQL',
    rationale: 'Standard guardrail',
    mustRules: ['Use Drizzle ORM'],
    mustNotRules: [],
    verificationChecks: ['MUST: Use Drizzle ORM'],
    ...overrides,
  };
}

function makeState(docs: MatchedDocResult[], managedCommentId?: string): IssueSpecState {
  return {
    issueKey: 'PROJ-12',
    projectKey: 'PROJ',
    docs,
    conflicts: [],
    pinnedPageIds: [],
    removedPageIds: [],
    sourceHash: 'abc',
    managedCommentId,
    syncedTarget: 'NONE',
    auditLevel: 'AUTO_CQL',
  };
}

const settings: ProjectSettings = {
  projectKey: 'PROJ',
  spaces: ['ENG'],
  labels: ['adr'],
  autoSync: true,
  minConfidence: 45,
  commentFallback: true,
};

describe('jiraSyncService idempotency & diffing', () => {
  let remoteLinks: JiraRemoteLink[];

  beforeEach(() => {
    vi.clearAllMocks();
    remoteLinks = [];
    vi.mocked(getRemoteLinks).mockImplementation(async () => [...remoteLinks]);
    vi.mocked(upsertRemoteLink).mockImplementation(async (_issueKey, doc) => {
      const globalId = `${REMOTELINK_PREFIX}${doc.pageId}`;
      remoteLinks = remoteLinks.filter((l) => l.globalId !== globalId);
      remoteLinks.push({
        id: Number(doc.pageId),
        globalId,
        object: {
          url: doc.url,
          title: buildRemoteLinkTitle(doc),
          summary: doc.rationale,
        },
      });
    });
    vi.mocked(deleteRemoteLinkByGlobalId).mockImplementation(async (_issueKey, globalId) => {
      remoteLinks = remoteLinks.filter((l) => l.globalId !== globalId);
    });
    vi.mocked(updateCustomField).mockResolvedValue(false);
    vi.mocked(upsertManagedComment).mockImplementation(async (_issueKey, _md, existingId) => {
      return existingId ?? 'comment-42';
    });
    vi.mocked(setIssueEntityProperty).mockResolvedValue(true);
  });

  it('skips unchanged Remote Links on repeat sync and updates the single managed comment in place (NFR-03)', async () => {
    const doc1 = makeDoc('101');
    const doc2 = makeDoc('102');

    const first = await syncIssueToJira(makeState([doc1, doc2]), settings);
    expect(upsertRemoteLink).toHaveBeenCalledTimes(2);
    expect(deleteRemoteLinkByGlobalId).not.toHaveBeenCalled();
    expect(first.syncedTarget).toBe('MANAGED_COMMENT');
    expect(first.managedCommentId).toBe('comment-42');

    vi.clearAllMocks();
    vi.mocked(getRemoteLinks).mockImplementation(async () => [...remoteLinks]);
    vi.mocked(upsertManagedComment).mockImplementation(async (_issueKey, _md, existingId) => {
      return existingId ?? 'comment-99';
    });
    vi.mocked(setIssueEntityProperty).mockResolvedValue(true);

    const second = await syncIssueToJira(first, settings);
    // Zero redundant RemoteLink upserts when title and URL are unchanged
    expect(upsertRemoteLink).not.toHaveBeenCalled();
    expect(deleteRemoteLinkByGlobalId).not.toHaveBeenCalled();
    // Same managed comment ID reused in place
    expect(upsertManagedComment).toHaveBeenCalledWith('PROJ-12', expect.any(String), 'comment-42');
    expect(second.managedCommentId).toBe('comment-42');
  });

  it('upserts only changed Remote Links and deletes removed SpecGuard-owned links', async () => {
    const doc1 = makeDoc('101');
    const doc2 = makeDoc('102');
    await syncIssueToJira(makeState([doc1, doc2]), settings);

    // Non-SpecGuard link must never be touched
    remoteLinks.push({
      id: 999,
      globalId: 'other-app:link:999',
      object: { url: 'https://other.example.com', title: 'Other link' },
    });

    vi.clearAllMocks();
    vi.mocked(getRemoteLinks).mockImplementation(async () => [...remoteLinks]);
    vi.mocked(upsertManagedComment).mockResolvedValue('comment-42');
    vi.mocked(setIssueEntityProperty).mockResolvedValue(true);

    const updatedDoc1 = makeDoc('101', { lifecycleStatus: 'DEPRECATED' });
    await syncIssueToJira(makeState([updatedDoc1], 'comment-42'), settings);

    expect(upsertRemoteLink).toHaveBeenCalledTimes(1);
    expect(upsertRemoteLink).toHaveBeenCalledWith('PROJ-12', updatedDoc1);
    expect(deleteRemoteLinkByGlobalId).toHaveBeenCalledTimes(1);
    expect(deleteRemoteLinkByGlobalId).toHaveBeenCalledWith(
      'PROJ-12',
      `${REMOTELINK_PREFIX}102`
    );
  });
});
