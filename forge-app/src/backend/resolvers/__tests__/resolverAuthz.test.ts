import { describe, expect, it } from 'vitest';
import { resolveScopedProjectKey } from '../hubResolver';
import { resolveContextIssueKey, resolveContextProjectKey } from '../panelResolver';

describe('resolver authorization & context scoping (NFR-04)', () => {
  describe('panelResolver context derivation', () => {
    it('derives issueKey and projectKey strictly from Forge extension context', () => {
      const ctx = {
        accountId: 'acc-1',
        extension: {
          issue: { key: 'proj-42' },
          project: { key: 'proj' },
        },
      };

      expect(resolveContextIssueKey(ctx)).toBe('PROJ-42');
      expect(resolveContextProjectKey(ctx)).toBe('PROJ');
    });

    it('falls back to issueKey prefix when extension.project is omitted', () => {
      const ctx = {
        extension: {
          issue: { key: 'eng-105' },
        },
      };

      expect(resolveContextIssueKey(ctx)).toBe('ENG-105');
      expect(resolveContextProjectKey(ctx)).toBe('ENG');
    });

    it('throws when Forge issue context is missing rather than accepting spoofed payloads', () => {
      expect(() => resolveContextIssueKey({})).toThrow(/Missing Jira issue context/);
      expect(() => resolveContextIssueKey(undefined)).toThrow(/Missing Jira issue context/);
      expect(() => resolveContextProjectKey({})).toThrow(/Missing Jira project context/);
    });
  });

  describe('hubResolver project scoping', () => {
    const browsable = new Set(['PROJ', 'ENG']);

    it('enforces jira:projectPage extension project and ignores spoofed payload projectKey', () => {
      const projectPageCtx = {
        extension: {
          project: { key: 'proj' },
        },
      };

      expect(resolveScopedProjectKey(projectPageCtx, 'SECRET', browsable)).toEqual({
        projectKey: 'PROJ',
        forbidden: false,
      });
    });

    it('marks jira:projectPage forbidden if caller cannot browse that project', () => {
      const projectPageCtx = {
        extension: {
          project: { key: 'SECRET' },
        },
      };

      expect(resolveScopedProjectKey(projectPageCtx, undefined, browsable)).toEqual({
        projectKey: 'SECRET',
        forbidden: true,
      });
    });

    it('allows globalPage to filter by a browsable project and rejects non-browsable projects', () => {
      expect(resolveScopedProjectKey({}, 'eng', browsable)).toEqual({
        projectKey: 'ENG',
        forbidden: false,
      });
      expect(resolveScopedProjectKey({}, 'SECRET', browsable)).toEqual({
        projectKey: 'SECRET',
        forbidden: true,
      });
      expect(resolveScopedProjectKey({}, undefined, browsable)).toEqual({
        projectKey: undefined,
        forbidden: false,
      });
    });
  });
});
