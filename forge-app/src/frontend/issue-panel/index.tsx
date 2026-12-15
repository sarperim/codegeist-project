import React, { useEffect, useState } from 'react';
import { invokeRpc } from '../utils/invokeRpc';
import ForgeReconciler, {
  Box,
  Button,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  useProductContext,
} from '@forge/react';
import type { PanelStateResponse } from '../../shared/types';
import { AddSpecPicker } from './components/AddSpecPicker';
import { AlertBanner } from './components/AlertBanner';
import { SpecCard } from './components/SpecCard';

const IssuePanelApp: React.FC = () => {
  const context = useProductContext();
  const issueKey = (context?.extension?.issue as { key?: string } | undefined)?.key;
  const projectKey = (context?.extension?.project as { key?: string } | undefined)?.key;

  const [data, setData] = useState<PanelStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadState = async (): Promise<void> => {
    if (!issueKey) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await invokeRpc<PanelStateResponse>('getIssueState', {
        issueKey,
        projectKey,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load SpecGuard state.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadState();
  }, [issueKey]);

  const handleRescan = async (): Promise<void> => {
    if (!issueKey) return;
    setBusy(true);
    setError(null);
    try {
      const res = await invokeRpc<PanelStateResponse>('rescanIssue', {
        issueKey,
        projectKey,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-scan failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (pageId: string): Promise<void> => {
    if (!issueKey) return;
    setBusy(true);
    setError(null);
    try {
      const res = await invokeRpc<PanelStateResponse>('removeDoc', {
        issueKey,
        projectKey,
        pageId,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove spec.');
    } finally {
      setBusy(false);
    }
  };

  const handlePin = async (pageId: string): Promise<void> => {
    if (!issueKey) return;
    setBusy(true);
    setError(null);
    try {
      const res = await invokeRpc<PanelStateResponse>('pinDoc', {
        issueKey,
        projectKey,
        pageId,
      });
      setData(res);
      setShowPicker(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to attach spec.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Box padding="space.150">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" />
          <Text>Scanning Confluence ADRs & BA specs...</Text>
        </Inline>
      </Box>
    );
  }

  const state = data?.state;
  const resolvedProject = state?.projectKey ?? projectKey ?? '';

  return (
    <Box padding="space.150">
      <Stack space="space.150">
        {error && (
          <SectionMessage appearance="error" title="SpecGuard Error">
            <Text>{error}</Text>
          </SectionMessage>
        )}

        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.100" alignBlock="center">
            <Text>
              <Strong>{`${state?.docs.length ?? 0} Linked Spec(s)`}</Strong>
            </Text>
            {state && (
              <Lozenge appearance={state.auditLevel === 'ROVO_AUDITED' ? 'new' : 'default'}>
                {state.auditLevel === 'ROVO_AUDITED' ? 'Rovo Audited' : 'Auto-CQL'}
              </Lozenge>
            )}
            {state && state.syncedTarget !== 'NONE' && (
              <Lozenge appearance="success">
                {state.syncedTarget === 'CUSTOM_FIELD'
                  ? 'Synced: Field'
                  : state.syncedTarget === 'MANAGED_COMMENT'
                    ? 'Synced: Comment'
                    : 'Synced: Links'}
              </Lozenge>
            )}
          </Inline>

          <Inline space="space.100">
            <Button
              appearance="subtle"
              isDisabled={busy}
              onClick={() => setShowPicker((prev) => !prev)}
            >
              {showPicker ? 'Close Search' : 'Add Spec'}
            </Button>
            <Button
              appearance="primary"
              isDisabled={busy}
              onClick={handleRescan}
            >
              Re-scan
            </Button>
          </Inline>
        </Inline>

        {showPicker && resolvedProject && (
          <AddSpecPicker
            projectKey={resolvedProject}
            linkedPageIds={(state?.docs ?? []).map((d) => d.pageId)}
            busy={busy}
            onPin={handlePin}
          />
        )}

        {state && state.conflicts.length > 0 && (
          <AlertBanner conflicts={state.conflicts} />
        )}

        {state && state.docs.length === 0 ? (
          <SectionMessage appearance="information" title="No Linked Specifications">
            <Text>
              No matching Confluence ADRs or BA specs were found for labels (
              {data?.settings.labels.join(', ')}). Click &quot;Add Spec&quot; to attach one
              manually or adjust spaces in SpecGuard Project Settings.
            </Text>
          </SectionMessage>
        ) : (
          <Stack space="space.100">
            {(state?.docs ?? []).map((doc) => (
              <SpecCard
                key={doc.pageId}
                doc={doc}
                busy={busy}
                onRemove={handleRemove}
              />
            ))}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanelApp />
  </React.StrictMode>
);
