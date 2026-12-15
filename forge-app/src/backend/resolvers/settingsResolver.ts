import Resolver from '@forge/resolver';
import type {
  CreateFieldResponse,
  ProjectSettings,
  SettingsPageDataResponse,
} from '../../shared/types';
import { listSpaces } from '../services/confluenceService';
import { createAgentContextField, listTextFields } from '../services/jiraApiService';
import { getProjectSettings, saveProjectSettings } from '../services/kvsService';

const resolver = new Resolver();

resolver.define('getProjectSettings', async (req): Promise<SettingsPageDataResponse> => {
  const { projectKey } = (req.payload ?? {}) as { projectKey?: string };
  if (!projectKey) {
    throw new Error('projectKey is required');
  }

  const [settings, spaces, textFields] = await Promise.all([
    getProjectSettings(projectKey),
    listSpaces(true),
    listTextFields(),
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

export const settingsHandler = resolver.getDefinitions();
