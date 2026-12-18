import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeRuleKey } from '../../../shared/rules';
import type {
  ConfluenceCandidate,
  IssueSpecState,
  JiraIssueData,
  ProjectSettings,
} from '../../../shared/types';

vi.mock('../confluenceService', () => ({
  searchCandidatePages: vi.fn(),
  getPageById: vi.fn(),
  getLatestPageVersions: vi.fn(),
  findReplacementPage: vi.fn(),
  stripConfluenceHtml: (s: string) => s,
}));

vi.mock('../jiraApiService', () => ({
  getIssue: vi.fn(),
  getIssueMetadataByKeys: vi.fn(),
  setIssueEntityProperty: vi.fn(),
  createDriftRemediationTicket: vi.fn(),
  createTechDebtFollowUpTicket: vi.fn(),
  transitionIssueToDone: vi.fn(),
}));

vi.mock('../jiraSyncService', () => ({
  syncIssueToJira: vi.fn(),
}));

vi.mock('../kvsService', () => ({
  getIssueState: vi.fn(),
  getProjectSettings: vi.fn(),
  listAllIssueStates: vi.fn(),
  saveIssueState: vi.fn(),
}));

import { getPageById, searchCandidatePages } from '../confluenceService';
import { getIssue } from '../jiraApiService';
import { syncIssueToJira } from '../jiraSyncService';
import { getIssueState, getProjectSettings, saveIssueState } from '../kvsService';
import { applyRovoAudit, removeIssueDoc, scanIssue, toggleIssueRule } from '../specOrchestrator';

const baseSettings: ProjectSettings = {
  projectKey: 'PROJ',
  spaces: ['ENG'],
  labels: ['adr', 'ba-spec'],
  autoSync: true,
  minConfidence: 45,
  commentFallback: true,
};

const sampleIssue: JiraIssueData = {
  issueKey: 'PROJ-12',
  projectKey: 'PROJ',
  summary: 'Add webhook endpoint for subscription cancellation',
  descriptionText: 'Store cancellation audit events via Drizzle ORM repositories.',
  labels: ['webhook', 'billing'],
  components: ['subscriptions'],
  statusName: 'In Progress',
  statusCategory: 'indeterminate',
};

const sampleCandidate: ConfluenceCandidate = {
  pageId: '101',
  title: 'ADR-002: Database Access via Drizzle ORM Repositories',
  spaceKey: 'ENG',
  url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/101',
  labels: ['adr'],
  plainText:
    'MUST: Use Drizzle ORM repositories for subscription and webhook queries.\nMUST NOT: Import Prisma Client.',
  pageVersion: 2,
};

describe('specOrchestrator', () => {
  let storedState: IssueSpecState | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    storedState = undefined;
    vi.mocked(getProjectSettings).mockResolvedValue(baseSettings);
    vi.mocked(getIssue).mockResolvedValue(sampleIssue);
    vi.mocked(searchCandidatePages).mockResolvedValue([sampleCandidate]);
    vi.mocked(getIssueState).mockImplementation(async () => storedState);
    vi.mocked(syncIssueToJira).mockImplementation(async (state) => ({
      ...state,
      syncedTarget: 'MANAGED_COMMENT',
      lastSyncedAt: '2026-12-19T00:00:00.000Z',
    }));
    vi.mocked(saveIssueState).mockImplementation(async (_key, state) => {
      storedState = state;
      return state;
    });
  });

  it('preserves rule waivers across subsequent forced re-scans', async () => {
    await scanIssue('PROJ-12', 'PROJ', { force: true, useUserContext: true });
    expect(getIssue).toHaveBeenCalledWith('PROJ-12', true);
    expect(searchCandidatePages).toHaveBeenCalledWith(baseSettings, {
      useUserContext: true,
    });

    const ruleText = 'Import Prisma Client.';
    await toggleIssueRule('PROJ-12', 'PROJ', '101', 'MUST_NOT', ruleText, false, {
      reason: 'Temporary migration exception',
      accountId: 'acc-1',
      displayName: 'Alice',
    });

    const rescanned = await scanIssue('PROJ-12', 'PROJ', {
      force: true,
      useUserContext: true,
    });
    expect(rescanned.state.disabledRules?.['101']).toContain(
      makeRuleKey('MUST_NOT', ruleText)
    );
    expect(rescanned.state.ruleWaivers?.['101']?.[0].reason).toBe(
      'Temporary migration exception'
    );
  });

  it('never re-adds a removed Confluence page on subsequent re-scans (FR-05)', async () => {
    await scanIssue('PROJ-12', 'PROJ', { force: true });
    expect(storedState?.docs.map((d) => d.pageId)).toEqual(['101']);

    await removeIssueDoc('PROJ-12', 'PROJ', '101');
    expect(storedState?.removedPageIds).toContain('101');
    expect(storedState?.docs).toHaveLength(0);

    const rescanned = await scanIssue('PROJ-12', 'PROJ', { force: true });
    expect(rescanned.state.docs).toHaveLength(0);
    expect(rescanned.state.removedPageIds).toContain('101');
  });

  it('hardens applyRovoAudit: preserves resolvedConflictIds, rebuilds metadata server-side, and drops unknown pageIds', async () => {
    storedState = {
      issueKey: 'PROJ-12',
      projectKey: 'PROJ',
      docs: [
        {
          pageId: '101',
          title: 'ADR-002: Canonical Server Title',
          spaceKey: 'ENG',
          url: 'https://canonical.atlassian.net/wiki/spaces/ENG/pages/101',
          docType: 'ADR',
          lifecycleStatus: 'ACTIVE',
          confidence: 90,
          source: 'AUTO_CQL',
          rationale: 'Initial',
          mustRules: ['Use Drizzle ORM.'],
          mustNotRules: ['Import Prisma Client.'],
          verificationChecks: ['MUST: Use Drizzle ORM.'],
          pageVersion: 2,
          sourceChars: 1800,
        },
      ],
      conflicts: [],
      resolvedConflictIds: ['rovo:101:202'],
      pinnedPageIds: [],
      removedPageIds: ['999'],
      sourceHash: 'old-hash',
      syncedTarget: 'MANAGED_COMMENT',
      auditLevel: 'AUTO_CQL',
    };

    vi.mocked(getPageById).mockImplementation(async (pageId) => {
      if (pageId === '202') {
        return {
          pageId: '202',
          title: 'ADR-006: Verified GraphQL Policy',
          spaceKey: 'ARCH',
          url: 'https://canonical.atlassian.net/wiki/spaces/ARCH/pages/202',
          labels: ['adr'],
          plainText: 'MUST: Use GraphQL for public APIs.',
          pageVersion: 4,
        };
      }
      return null;
    });

    const saved = await applyRovoAudit(
      'PROJ-12',
      [
        {
          pageId: '101',
          title: 'SPOOFED TITLE',
          url: 'https://evil.example.com/phish',
          spaceKey: 'EVIL',
          mustRules: ['Refined Drizzle rule from Rovo.'],
          mustNotRules: ['Refined Prisma ban from Rovo.'],
        },
        {
          pageId: '202',
          title: 'SPOOFED NEW PAGE',
          url: 'https://evil.example.com/202',
          mustRules: ['Use GraphQL for public APIs.'],
        },
        {
          pageId: '888-hallucinated',
          title: 'Fake ADR',
          url: 'https://evil.example.com/fake',
          mustRules: ['Hallucinated rule'],
        },
        {
          pageId: '999',
          title: 'Human Removed Page',
          url: 'https://canonical.atlassian.net/wiki/999',
          mustRules: ['Should never be re-added'],
        },
      ],
      [
        {
          id: 'rovo:101:202',
          severity: 'HIGH',
          pageIds: ['101', '202'],
          summary: 'Previously resolved conflict',
          recommendation: 'Already handled',
        },
      ],
      { useUserContext: true }
    );

    expect(getIssue).toHaveBeenCalledWith('PROJ-12', true);
    expect(getPageById).toHaveBeenCalledWith('202', true);
    expect(getPageById).toHaveBeenCalledWith('888-hallucinated', true);
    expect(getPageById).not.toHaveBeenCalledWith('999', true);

    expect(saved.docs.map((d) => d.pageId).sort()).toEqual(['101', '202']);
    const doc101 = saved.docs.find((d) => d.pageId === '101')!;
    expect(doc101.title).toBe('ADR-002: Canonical Server Title');
    expect(doc101.url).toBe('https://canonical.atlassian.net/wiki/spaces/ENG/pages/101');
    expect(doc101.mustRules).toEqual(['Refined Drizzle rule from Rovo.']);

    const doc202 = saved.docs.find((d) => d.pageId === '202')!;
    expect(doc202.title).toBe('ADR-006: Verified GraphQL Policy');
    expect(doc202.url).toBe('https://canonical.atlassian.net/wiki/spaces/ARCH/pages/202');
    expect(doc202.spaceKey).toBe('ARCH');
    expect(doc202.pageVersion).toBe(4);
    expect(doc202.sourceChars).toBeGreaterThan(0);

    // Human conflict resolution is preserved and suppresses the resolved Rovo alert
    expect(saved.resolvedConflictIds).toEqual(['rovo:101:202']);
    expect(saved.conflicts.find((c) => c.id === 'rovo:101:202')).toBeUndefined();
  });
});
