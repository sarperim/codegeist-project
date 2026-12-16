import Resolver from '@forge/resolver';
import { getExpiredWaivers, hasDocDrift } from '../../shared/rules';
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

resolver.define('getProjectSettings', async (req): Promise<SettingsPageDataResponse> => {
  const { projectKey } = (req.payload ?? {}) as { projectKey?: string };
  if (!projectKey) {
    throw new Error('projectKey is required');
  }

  const [settings, spaces, textFields] = await Promise.all([
    getProjectSettings(projectKey),
    listSpaces(false).catch(() => []),
    listTextFields().catch(() => []),
  ]);

  return { settings, spaces, textFields };
});

resolver.define('saveProjectSettings', async (req): Promise<ProjectSettings> => {
  const { projectKey, settings } = (req.payload ?? {}) as {
    projectKey?: string;
    settings?: Partial<ProjectSettings>;
  };
  if (!projectKey || !settings) {
    throw new Error('projectKey and settings are required');
  }

  return saveProjectSettings(projectKey, settings);
});

resolver.define('createAgentContextField', async (req): Promise<CreateFieldResponse> => {
  const { projectKey } = (req.payload ?? {}) as { projectKey?: string };
  if (!projectKey) {
    throw new Error('projectKey is required');
  }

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
  const { projectKey, spaceKey } = (req.payload ?? {}) as {
    projectKey?: string;
    spaceKey?: string;
  };
  if (!projectKey || !spaceKey) {
    throw new Error('projectKey and spaceKey are required');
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
  const { projectKey } = (req.payload ?? {}) as { projectKey?: string };
  if (!projectKey) {
    throw new Error('projectKey is required');
  }

  const normalizedProjectKey = projectKey.trim().toUpperCase();
  const { created, skipped } = await seedDemoJiraTickets(normalizedProjectKey);
  const presetBySummary = new Map(
    DEMO_SEED_TICKETS.map((t) => [t.summary.trim().toLowerCase(), t.demoPreset])
  );

  const tasks: Array<() => Promise<void>> = [
    ...created.map((ticket) => async () => {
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
    ...skipped.map((ticket) => async () => {
      try {
        const existingState = await getIssueState(ticket.key);
        const preset = presetBySummary.get(ticket.summary.trim().toLowerCase());
        const needsPreset =
          preset &&
          (preset.kind === 'EXPIRED_WAIVER'
            ? !existingState || getExpiredWaivers(existingState).length === 0
            : !existingState || !existingState.docs.some(hasDocDrift));

        if (needsPreset && preset) {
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
  ];

  for (let i = 0; i < tasks.length; i += 5) {
    await Promise.allSettled(tasks.slice(i, i + 5).map((fn) => fn()));
  }

  return {
    projectKey: normalizedProjectKey,
    created,
    skipped,
  };
});

export const settingsHandler = resolver.getDefinitions();
