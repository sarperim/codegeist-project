import Resolver from '@forge/resolver';
import { hasDocDrift } from '../../shared/rules';
import type {
  CreateFieldResponse,
  ProjectSettings,
  SeedDemoDocsResponse,
  SeedDemoTicketsResponse,
  SettingsPageDataResponse,
} from '../../shared/types';
import { listSpaces, seedDemoPages } from '../services/confluenceService';
import { DEMO_SEED_TICKETS } from '../services/demoSeedData';
import {
  createAgentContextField,
  listTextFields,
  seedDemoJiraTickets,
} from '../services/jiraApiService';
import { getIssueState, getProjectSettings, saveProjectSettings } from '../services/kvsService';
import { applyDemoTicketPreset, scanIssue } from '../services/specOrchestrator';

const resolver = new Resolver();

function resolveSettingsProjectKey(context: unknown, payloadProjectKey?: string): string {
  const ext = (context as { extension?: { project?: { key?: string } } } | undefined)?.extension;
  const key = ext?.project?.key?.trim() || payloadProjectKey?.trim();
  if (!key) {
    throw new Error('projectKey is required');
  }
  return key.toUpperCase();
}

resolver.define('getProjectSettings', async (req): Promise<SettingsPageDataResponse> => {
  const { projectKey: payloadKey } = (req.payload ?? {}) as { projectKey?: string };
  const projectKey = resolveSettingsProjectKey(req.context, payloadKey);

  const [settings, spaces, textFields] = await Promise.all([
    getProjectSettings(projectKey),
    listSpaces(true).catch(() => []),
    listTextFields().catch(() => []),
  ]);

  return { settings, spaces, textFields };
});

resolver.define('saveProjectSettings', async (req): Promise<ProjectSettings> => {
  const { projectKey: payloadKey, settings } = (req.payload ?? {}) as {
    projectKey?: string;
    settings?: Partial<ProjectSettings>;
  };
  const projectKey = resolveSettingsProjectKey(req.context, payloadKey);
  if (!settings) {
    throw new Error('settings are required');
  }

  return saveProjectSettings(projectKey, settings);
});

resolver.define('createAgentContextField', async (req): Promise<CreateFieldResponse> => {
  const { projectKey: payloadKey } = (req.payload ?? {}) as { projectKey?: string };
  const projectKey = resolveSettingsProjectKey(req.context, payloadKey);

  const created = await createAgentContextField();
  const updatedSettings = await saveProjectSettings(projectKey, {
    agentContextFieldId: created.id,
  });

  return {
    fieldId: created.id,
    fieldName: created.name,
    settings: updatedSettings,
  };
});

resolver.define('seedDemoDocs', async (req): Promise<SeedDemoDocsResponse> => {
  const { projectKey: payloadKey, spaceKey } = (req.payload ?? {}) as {
    projectKey?: string;
    spaceKey?: string;
  };
  const projectKey = resolveSettingsProjectKey(req.context, payloadKey);
  if (!spaceKey) {
    throw new Error('spaceKey is required');
  }

  const trimmedSpace = spaceKey.trim();
  const normalizedSpace = trimmedSpace.startsWith('~')
    ? trimmedSpace
    : trimmedSpace.toUpperCase();

  const { created, skipped } = await seedDemoPages(normalizedSpace);
  const current = await getProjectSettings(projectKey);
  const mergedSpaces = Array.from(new Set([...current.spaces, normalizedSpace]));
  const settings = await saveProjectSettings(projectKey, { spaces: mergedSpaces });

  return {
    spaceKey: normalizedSpace,
    created,
    skipped,
    settings,
  };
});

resolver.define('seedDemoTickets', async (req): Promise<SeedDemoTicketsResponse> => {
  const { projectKey: payloadKey } = (req.payload ?? {}) as { projectKey?: string };
  const normalizedProjectKey = resolveSettingsProjectKey(req.context, payloadKey);
  const { created, skipped } = await seedDemoJiraTickets(normalizedProjectKey);
  const presetBySummary = new Map(
    DEMO_SEED_TICKETS.map((t) => [t.summary.trim().toLowerCase(), t.demoPreset])
  );

  await Promise.allSettled([
    ...created.map(async (ticket) => {
      try {
        const preset = presetBySummary.get(ticket.summary.trim().toLowerCase());
        if (preset) {
          await applyDemoTicketPreset(ticket.key, normalizedProjectKey, preset);
        } else {
          await scanIssue(ticket.key, normalizedProjectKey, {
            force: true,
            useUserContext: false,
          });
        }
      } catch (err) {
        console.warn(`Initial scan for demo ticket ${ticket.key} failed:`, err);
      }
    }),
    ...skipped.map(async (ticket) => {
      try {
        const existingState = await getIssueState(ticket.key);
        const preset = presetBySummary.get(ticket.summary.trim().toLowerCase());
        if (preset && (!existingState || !existingState.docs.some(hasDocDrift))) {
          await applyDemoTicketPreset(ticket.key, normalizedProjectKey, preset);
        } else if (!existingState) {
          await scanIssue(ticket.key, normalizedProjectKey, {
            force: true,
            useUserContext: false,
          });
        }
      } catch (err) {
        console.warn(`Backfill scan for skipped demo ticket ${ticket.key} failed:`, err);
      }
    }),
  ]);

  return {
    projectKey: normalizedProjectKey,
    created,
    skipped,
  };
});

export const settingsHandler = resolver.getDefinitions();
