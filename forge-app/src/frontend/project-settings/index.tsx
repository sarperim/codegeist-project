import React, { useEffect, useState } from 'react';
import { LABEL_PRESETS } from '../../shared/constants';
import { formatUiError } from '../utils/formatError';
import { invokeRpc } from '../utils/invokeRpc';
import ForgeReconciler, {
  Box,
  Button,
  Checkbox,
  Heading,
  Inline,
  Label,
  Link,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Text,
  Textfield,
  useProductContext,
} from '@forge/react';
import type {
  CreateFieldResponse,
  ProjectSettings,
  SeedDemoDocsResponse,
  SeedDemoTicketResult,
  SeedDemoTicketsResponse,
  SettingsPageDataResponse,
} from '../../shared/types';

const ProjectSettingsApp: React.FC = () => {
  const context = useProductContext();
  const projectKey = (context?.extension?.project as { key?: string } | undefined)?.key;
  const siteUrl = (context as { siteUrl?: string } | undefined)?.siteUrl;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [spacesInput, setSpacesInput] = useState('');
  const [labelsInput, setLabelsInput] = useState('adr, ba-spec, architecture');
  const [minConfidence, setMinConfidence] = useState('45');
  const [autoSync, setAutoSync] = useState(true);
  const [commentFallback, setCommentFallback] = useState(true);
  const [agentContextFieldId, setAgentContextFieldId] = useState<string>('');
  const [seedSpaceKey, setSeedSpaceKey] = useState<string>('');
  const [seededTickets, setSeededTickets] = useState<SeedDemoTicketResult[]>([]);
  const [availableSpaces, setAvailableSpaces] = useState<Array<{ key: string; name: string }>>([]);
  const [textFields, setTextFields] = useState<Array<{ id: string; name: string }>>([]);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!projectKey) return;
    let active = true;

    const load = async (): Promise<void> => {
      setLoading(true);
      try {
        const data = await invokeRpc<SettingsPageDataResponse>('getProjectSettings', {
          projectKey,
        });
        if (!active) return;

        setSpacesInput(data.settings.spaces.join(', '));
        setLabelsInput(data.settings.labels.join(', '));
        setMinConfidence(String(data.settings.minConfidence));
        setAutoSync(data.settings.autoSync);
        setCommentFallback(data.settings.commentFallback);
        setAgentContextFieldId(data.settings.agentContextFieldId ?? '');
        setAvailableSpaces(data.spaces);
        setTextFields(data.textFields);
        const preferredSpace =
          data.settings.spaces[0] ??
          data.spaces.find((s) => !s.key.startsWith('~'))?.key ??
          data.spaces[0]?.key ??
          '';
        setSeedSpaceKey(preferredSpace);
      } catch (err) {
        if (!active) return;
        setMessage({
          type: 'error',
          text: err instanceof Error ? err.message : 'Failed to load settings.',
        });
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [projectKey]);

  const handleSave = async (): Promise<void> => {
    if (!projectKey) return;
    setSaving(true);
    setMessage(null);
    try {
      const parsedSpaces = spacesInput
        .split(',')
        .map((s) => {
          const trimmed = s.trim();
          return trimmed.startsWith('~') ? trimmed : trimmed.toUpperCase();
        })
        .filter(Boolean);
      const parsedLabels = labelsInput
        .split(',')
        .map((l) => l.trim().toLowerCase())
        .filter(Boolean);

      const saved = await invokeRpc<ProjectSettings>('saveProjectSettings', {
        projectKey,
        settings: {
          spaces: parsedSpaces,
          labels: parsedLabels,
          minConfidence: Number(minConfidence) || 45,
          autoSync,
          commentFallback,
          agentContextFieldId: agentContextFieldId || undefined,
        },
      });
      setSpacesInput(saved.spaces.join(', '));
      setLabelsInput(saved.labels.join(', '));
      setMessage({ type: 'success', text: 'SpecGuard project settings saved.' });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateField = async (): Promise<void> => {
    if (!projectKey) return;
    setSaving(true);
    setMessage(null);
    try {
      const created = await invokeRpc<CreateFieldResponse>('createAgentContextField', {
        projectKey,
      });
      setTextFields((prev) => [...prev, { id: created.fieldId, name: created.fieldName }]);
      setAgentContextFieldId(created.fieldId);
      setMessage({
        type: 'success',
        text: `Created and bound "${created.fieldName}" (${created.fieldId}). Add it to your project issue screen for direct field visibility, or rely on Managed Comment Fallback.`,
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to create custom field.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDemoDocs = async (): Promise<void> => {
    if (!projectKey || !seedSpaceKey) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await invokeRpc<SeedDemoDocsResponse>('seedDemoDocs', {
        projectKey,
        spaceKey: seedSpaceKey,
      });
      setSpacesInput(res.settings.spaces.join(', '));
      setMessage({
        type: 'success',
        text: `Demo specs seeded into space "${res.spaceKey}": ${res.created.length} created, ${res.skipped.length} already existed.`,
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: formatUiError(err, 'Failed to seed demo specs.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleFullDemoSetup = async (): Promise<void> => {
    if (!projectKey || !seedSpaceKey) return;
    setSaving(true);
    setMessage(null);
    try {
      const docsRes = await invokeRpc<SeedDemoDocsResponse>('seedDemoDocs', {
        projectKey,
        spaceKey: seedSpaceKey,
      });
      setSpacesInput(docsRes.settings.spaces.join(', '));
      const ticketsRes = await invokeRpc<SeedDemoTicketsResponse>('seedDemoTickets', {
        projectKey,
      });
      setSeededTickets([...ticketsRes.created, ...ticketsRes.skipped]);
      setMessage({
        type: 'success',
        text: `Full demo ready! Confluence "${docsRes.spaceKey}": ${docsRes.created.length} specs created (${docsRes.skipped.length} existed). Jira ${ticketsRes.projectKey}: ${ticketsRes.created.length} tickets created (${ticketsRes.skipped.length} existed).`,
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: formatUiError(err, 'Failed to run 1-click full demo setup.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDemoTickets = async (): Promise<void> => {
    if (!projectKey) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await invokeRpc<SeedDemoTicketsResponse>('seedDemoTickets', {
        projectKey,
      });
      setSeededTickets([...res.created, ...res.skipped]);
      setMessage({
        type: 'success',
        text: `Demo tickets ready in ${res.projectKey}: ${res.created.length} created, ${res.skipped.length} already existed.`,
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to seed demo tickets.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Box padding="space.200">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" />
          <Text>Loading SpecGuard settings...</Text>
        </Inline>
      </Box>
    );
  }

  const fieldOptions = [
    { label: 'None (use Managed Comment Fallback)', value: '' },
    ...textFields.map((f) => ({ label: `${f.name} (${f.id})`, value: f.id })),
  ];
  const selectedFieldOption =
    fieldOptions.find((o) => o.value === agentContextFieldId) ?? fieldOptions[0];

  return (
    <Box padding="space.200">
      <Stack space="space.200">
        <Heading size="medium">SpecGuard Settings ({projectKey})</Heading>

        {message && (
          <SectionMessage
            appearance={message.type === 'success' ? 'success' : 'error'}
            title={message.type === 'success' ? 'Saved' : 'Error'}
          >
            <Text>{message.text}</Text>
          </SectionMessage>
        )}

        <Stack space="space.050">
          <Label labelFor="spaces-input">Confluence Space Keys (comma-separated, blank = all)</Label>
          <Textfield
            id="spaces-input"
            name="spaces"
            placeholder="e.g. ENG, ARCH"
            value={spacesInput}
            onChange={(e) => setSpacesInput(String(e.target?.value ?? ''))}
          />
          {availableSpaces.length > 0 && (
            <Text>
              <Strong>Available spaces:</Strong>{' '}
              {availableSpaces.map((s) => `${s.key} (${s.name})`).join(', ')}
            </Text>
          )}
        </Stack>

        <Stack space="space.075">
          <Label labelFor="labels-input">Confluence Discovery Labels (comma-separated)</Label>
          <Inline space="space.050">
            {LABEL_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                appearance="subtle"
                onClick={() => setLabelsInput(preset.labels.join(', '))}
              >
                {preset.label}
              </Button>
            ))}
          </Inline>
          <Textfield
            id="labels-input"
            name="labels"
            placeholder="adr, rfc, prd, ba-spec, architecture"
            value={labelsInput}
            onChange={(e) => setLabelsInput(String(e.target?.value ?? ''))}
          />
        </Stack>

        <Stack space="space.050">
          <Label labelFor="confidence-input">Minimum Auto-Link Confidence (0–100)</Label>
          <Textfield
            id="confidence-input"
            name="minConfidence"
            value={minConfidence}
            onChange={(e) => setMinConfidence(String(e.target?.value ?? ''))}
          />
        </Stack>

        <Stack space="space.050">
          <Label labelFor="field-select">Agent Context Custom Field</Label>
          <Inline space="space.100" alignBlock="center">
            <Select
              inputId="field-select"
              options={fieldOptions}
              value={selectedFieldOption}
              onChange={(opt) => setAgentContextFieldId(String(opt?.value ?? ''))}
            />
            <Button
              appearance="subtle"
              isDisabled={saving}
              onClick={handleCreateField}
            >
              1-Click Create Agent Context Field
            </Button>
          </Inline>
        </Stack>

        <Checkbox
          label="Auto-sync Remote Links & Agent Context when issues are created or updated"
          isChecked={autoSync}
          onChange={(e) => setAutoSync(Boolean(e.target?.checked))}
        />

        <Checkbox
          label="Enable Managed Comment Fallback if Agent Context custom field is not bound/on screen"
          isChecked={commentFallback}
          onChange={(e) => setCommentFallback(Boolean(e.target?.checked))}
        />

        <Box>
          <Button appearance="primary" isDisabled={saving} onClick={handleSave}>
            Save Settings
          </Button>
        </Box>

        <Stack space="space.075">
          <Heading size="small">Demo &amp; Judge Quick Setup</Heading>
          <Text>
            Create all 6 sample ADR &amp; BA specification pages (with labels) inside your
            Confluence space in one click and bind that space to this Jira project.
          </Text>
          <Inline space="space.100" alignBlock="center">
            <Select
              inputId="seed-space-select"
              options={availableSpaces.map((s) => ({
                label: `${s.name} (${s.key})`,
                value: s.key,
              }))}
              value={
                availableSpaces
                  .map((s) => ({ label: `${s.name} (${s.key})`, value: s.key }))
                  .find((o) => o.value === seedSpaceKey) ?? undefined
              }
              placeholder="Select Confluence space..."
              onChange={(opt) => setSeedSpaceKey(String(opt?.value ?? ''))}
            />
            <Button
              appearance="primary"
              isDisabled={saving || !seedSpaceKey}
              onClick={handleFullDemoSetup}
            >
              1-Click Full Demo Setup (6 Specs + 3 Tickets)
            </Button>
            <Button
              appearance="default"
              isDisabled={saving || !seedSpaceKey}
              onClick={handleSeedDemoDocs}
            >
              Seed 6 Demo Specs Only
            </Button>
          </Inline>
          <Text>
            Then create 3 demo Jira tickets in this project to test multi-spec
            auto-linking, live conflict highlighting, and superseded ADR warnings:
          </Text>
          <Box>
            <Button
              appearance="default"
              isDisabled={saving}
              onClick={handleSeedDemoTickets}
            >
              Seed 3 Demo Jira Tickets
            </Button>
          </Box>
          {seededTickets.length > 0 && (
            <Stack space="space.050">
              {seededTickets.map((t) => (
                <Inline key={t.key} space="space.050" alignBlock="center">
                  {siteUrl ? (
                    <Link href={`${siteUrl}/browse/${t.key}`} openNewTab>
                      {t.key}
                    </Link>
                  ) : (
                    <Text>
                      <Strong>{t.key}</Strong>
                    </Text>
                  )}
                  <Text>{`— ${t.summary} (${t.scenario})`}</Text>
                </Inline>
              ))}
            </Stack>
          )}
        </Stack>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ProjectSettingsApp />
  </React.StrictMode>
);
