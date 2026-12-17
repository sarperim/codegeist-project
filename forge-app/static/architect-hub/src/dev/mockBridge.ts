// Local stand-in for @forge/bridge, aliased only by `npm run dev:mock`.
// Never bundled into the Forge build.
import type { HubOverviewResponse } from '../../../../src/shared/types';
import { demoOverview, largeOverview } from './fixtures';

const params = new URLSearchParams(window.location.search);
const scenario = params.get('scenario');

function initialData(): HubOverviewResponse {
  if (scenario === 'empty') {
    return { ...demoOverview, specs: [], tickets: [], conflictQueue: [], shippedDriftQueue: [], expiredWaiverQueue: [], uncoveredHighRiskTickets: [], waivers: [], complianceReports: [], waiverHotspots: [] };
  }
  if (scenario === 'large') return largeOverview(60, 400);
  return demoOverview;
}

const data = initialData();
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function invoke(functionKey: string, payload?: Record<string, unknown>): Promise<unknown> {
  await delay(350);
  if (scenario === 'error' && functionKey === 'getHubOverview') {
    throw new Error('Could not reach the SpecGuard resolver.');
  }
  switch (functionKey) {
    case 'createDriftRemediation':
      return { createdKey: 'OTO-21', summary: `Remediate ${String(payload?.issueKey)} for the new spec version` };
    case 'migrateSupersededSpec':
      return {
        migration: { oldPageId: String(payload?.oldPageId), newPageId: '1002', newPageTitle: 'ADR-002: Database Access via Drizzle ORM Repositories', migratedTicketKeys: ['OTO-3'], skippedTicketKeys: [] },
        overview: data,
      };
    default:
      return data;
  }
}

export const router = {
  open: async (url: string) => {
    window.open(url.startsWith('/') ? `https://example.atlassian.net${url}` : url, '_blank', 'noopener');
  },
};

export const rovo = {
  isEnabled: async () => scenario !== 'norovo',
  open: async (opts: { prompt?: string }) => {
    window.dispatchEvent(new CustomEvent('sg-mock-rovo', { detail: opts.prompt ?? '' }));
  },
};

export const view = {
  getContext: async () => ({ extension: scenario === 'global' ? {} : { project: { key: 'OTO' } } }),
  theme: { enable: async () => undefined },
};
