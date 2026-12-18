import { describe, expect, it } from 'vitest';
import { computeSourceHash, mergeIssueDocs } from '../mergeService';
import type { IssueSpecState, JiraIssueData, MatchedDocResult } from '../../../shared/types';

function makeDoc(pageId: string, confidence = 80, source: MatchedDocResult['source'] = 'AUTO_CQL'): MatchedDocResult {
  return {
    pageId,
    title: `Doc ${pageId}`,
    spaceKey: 'ENG',
    url: `https://example.atlassian.net/wiki/${pageId}`,
    docType: 'ADR',
    lifecycleStatus: 'ACTIVE',
    confidence,
    source,
    rationale: 'Matched rule',
    mustRules: ['MUST follow standard pattern'],
    mustNotRules: ['MUST NOT bypass validation'],
    verificationChecks: ['Check standard pattern'],
  };
}

describe('mergeService', () => {
  it('computes stable sourceHash and ignores whitespace differences while detecting content edits', () => {
    const issue1: JiraIssueData = {
      issueKey: 'PROJ-12',
      projectKey: 'PROJ',
      summary: 'Add webhook endpoint',
      descriptionText: 'Handle   subscription\ncancellation',
      labels: ['webhook', 'billing'],
      components: [],
    };
    const issue2: JiraIssueData = {
      ...issue1,
      descriptionText: 'Handle subscription cancellation',
      labels: ['billing', 'webhook'],
    };
    const issue3: JiraIssueData = {
      ...issue1,
      descriptionText: 'Handle subscription cancellation with GraphQL mutation',
    };

    expect(computeSourceHash(issue1)).toBe(computeSourceHash(issue2));
    expect(computeSourceHash(issue1)).not.toBe(computeSourceHash(issue3));

    const issueWithComponentsA: JiraIssueData = {
      ...issue1,
      components: ['Billing', 'Webhooks'],
    };
    const issueWithComponentsB: JiraIssueData = {
      ...issue1,
      components: ['webhooks', 'billing'],
    };
    const issueWithDifferentComponent: JiraIssueData = {
      ...issue1,
      components: ['Auth'],
    };
    expect(computeSourceHash(issueWithComponentsA)).toBe(
      computeSourceHash(issueWithComponentsB)
    );
    expect(computeSourceHash(issueWithComponentsA)).not.toBe(
      computeSourceHash(issueWithDifferentComponent)
    );
  });

  it('never re-adds removedPageIds and always retains pinnedPageIds', () => {
    const existing: IssueSpecState = {
      issueKey: 'PROJ-12',
      projectKey: 'PROJ',
      docs: [makeDoc('200', 100, 'MANUAL_PIN')],
      conflicts: [],
      pinnedPageIds: ['200'],
      removedPageIds: ['100'],
      sourceHash: 'hash',
      syncedTarget: 'CUSTOM_FIELD',
      auditLevel: 'AUTO_CQL',
    };

    const incoming = [makeDoc('100', 95, 'AUTO_CQL'), makeDoc('300', 75, 'AUTO_CQL')];
    const merged = mergeIssueDocs(incoming, existing);

    expect(merged.map((d) => d.pageId)).toEqual(['200', '300']);
    expect(merged.find((d) => d.pageId === '100')).toBeUndefined();
    expect(merged.find((d) => d.pageId === '200')?.source).toBe('MANUAL_PIN');
  });

  it('keeps serialized IssueSpecState well below 50 KB even with 10 docs x 30 rules (NFR-07)', () => {
    const docs = Array.from({ length: 10 }, (_, idx) => ({
      ...makeDoc(String(idx + 1)),
      mustRules: Array.from({ length: 15 }, (__, r) => `Enforce rule ${r + 1} for service ${idx + 1}.`),
      mustNotRules: Array.from({ length: 15 }, (__, r) => `Avoid anti-pattern ${r + 1} in module ${idx + 1}.`),
      verificationChecks: Array.from({ length: 30 }, (__, r) => `Check item ${r + 1}`),
      sourceChars: 4200,
    }));
    const state: IssueSpecState = {
      issueKey: 'PROJ-12',
      projectKey: 'PROJ',
      docs,
      conflicts: [],
      pinnedPageIds: [],
      removedPageIds: [],
      sourceHash: 'abc',
      syncedTarget: 'CUSTOM_FIELD',
      auditLevel: 'AUTO_CQL',
    };

    const byteLength = Buffer.byteLength(JSON.stringify(state), 'utf8');
    expect(byteLength).toBeLessThan(50 * 1024);
  });
});
