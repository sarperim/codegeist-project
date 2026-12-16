import Resolver from '@forge/resolver';
import type { ConfluenceMacroResponse } from '../../shared/types';
import { getLatestPageVersions } from '../services/confluenceService';
import { buildConfluenceMacroStatus } from '../services/hubService';
import { listAllIssueStates } from '../services/kvsService';

const resolver = new Resolver();

resolver.define('getMacroStatus', async (req): Promise<ConfluenceMacroResponse> => {
  const payload = (req.payload ?? {}) as { pageId?: string };
  const extContent = (req.context as { extension?: { content?: { id?: string } } } | undefined)
    ?.extension?.content;
  const pageId = String(payload.pageId ?? extContent?.id ?? '').trim();

  if (!pageId) {
    return {
      pageId: '',
      governedTickets: [],
    };
  }

  const states = await listAllIssueStates(100);
  try {
    const versions = await getLatestPageVersions([pageId]);
    const liveVersion = versions[pageId];
    if (liveVersion) {
      const enriched = states.map((s) => ({
        ...s,
        docs: s.docs.map((d) =>
          d.pageId === pageId ? { ...d, latestPageVersion: liveVersion } : d
        ),
      }));
      return buildConfluenceMacroStatus(pageId, enriched);
    }
  } catch (err) {
    console.warn('Macro live version check warning:', err);
  }

  return buildConfluenceMacroStatus(pageId, states);
});

export const macroHandler = resolver.getDefinitions();
