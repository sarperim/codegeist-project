import React, { useEffect, useState } from 'react';
import { rovo } from '@forge/bridge';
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
import {
  isComplianceReportOutdated,
  isTicketImplemented,
} from '../../shared/rules';
import type {
  CreateRemediationResponse,
  IssueSpecState,
  PanelStateResponse,
} from '../../shared/types';
import { formatUiError } from '../utils/formatError';
import { invokeRpc } from '../utils/invokeRpc';
import { AddSpecPicker } from './components/AddSpecPicker';
import { AlertBanner } from './components/AlertBanner';
import { ComplianceReportCard } from './components/ComplianceReportCard';
import { CustomRulesSection } from './components/CustomRulesSection';
import { McpSetupModal } from './components/McpSetupModal';
import { SpecCard } from './components/SpecCard';

function getInitialExpandedIds(state: IssueSpecState): Set<string> {
  const expanded = new Set<string>();
  if (state.docs.length > 0) {
    expanded.add(state.docs[0].pageId);
  }
  for (const conflict of state.conflicts) {
    if (conflict.severity === 'HIGH') {
      conflict.pageIds.forEach((id) => expanded.add(id));
    }
  }
  for (const pageId of Object.keys(state.disabledRules ?? {})) {
    expanded.add(pageId);
  }
  return expanded;
}

const IssuePanelApp: React.FC = () => {
  const context = useProductContext();
  const issueKey = (context?.extension?.issue as { key?: string } | undefined)?.key;
  const projectKey = (context?.extension?.project as { key?: string } | undefined)?.key;

  const [data, setData] = useState<PanelStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [showMcpModal, setShowMcpModal] = useState(false);
  const [rovoAvailable, setRovoAvailable] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [remediationCreated, setRemediationCreated] =
    useState<CreateRemediationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadState = async (): Promise<void> => {
    if (!issueKey) return;
    setLoading(true);
    setError(null);
    try {
      const res = await invokeRpc<PanelStateResponse>('getIssueState', {
        issueKey,
        projectKey,
      });
      setData(res);
      setExpandedIds(getInitialExpandedIds(res.state));
    } catch (err) {
      setError(formatUiError(err, 'Failed to load SpecGuard state.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadState();
  }, [issueKey]);

  useEffect(() => {
    rovo
      .isEnabled()
      .then(setRovoAvailable)
      .catch(() => setRovoAvailable(false));
  }, []);

  const handleRovoAudit = async (): Promise<void> => {
    if (!issueKey) return;
    try {
      await rovo.open({
        type: 'forge',
        agentKey: 'specguard-rovo-agent',
        agentName: 'SpecGuard Architect',
        prompt: `Audit ${issueKey} for applicable ADRs, deprecated or conflicting specs, and MUST/MUST NOT guardrails, then save and sync them.`,
      });
    } catch (err) {
      setError(formatUiError(err, 'Unable to open Rovo Chat.'));
    }
  };

  const runRpcUpdate = async (
    fnKey: string,
    payload: Record<string, unknown>,
    errFallback: string
  ): Promise<void> => {
    if (!issueKey) return;
    setBusy(true);
    setError(null);
    try {
      const res = await invokeRpc<PanelStateResponse>(fnKey, {
        issueKey,
        projectKey,
        ...payload,
      });
      setData(res);
    } catch (err) {
      setError(formatUiError(err, errFallback));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRemediation = async (pageId: string): Promise<void> => {
    if (!issueKey) return;
    setBusy(true);
    setError(null);
    setRemediationCreated(null);
    try {
      const created = await invokeRpc<CreateRemediationResponse>(
        'createDriftRemediation',
        {
          issueKey,
          projectKey,
          pageId,
        }
      );
      setRemediationCreated(created);
    } catch (err) {
      setError(formatUiError(err, 'Failed to create drift remediation ticket.'));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleExpand = (pageId: string): void => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(pageId)) {
        next.delete(pageId);
      } else {
        next.add(pageId);
      }
      return next;
    });
  };

  if (loading) {
    return (
      <Box padding="space.150">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" />
          <Text>Scanning Confluence ADRs &amp; BA specs...</Text>
        </Inline>
      </Box>
    );
  }

  const state = data?.state;
  const resolvedProject = state?.projectKey ?? projectKey ?? '';
  const allDocs = state?.docs ?? [];
  const docTitlesById = Object.fromEntries(allDocs.map((d) => [d.pageId, d.title]));

  return (
    <Box padding="space.150">
      <Stack space="space.150">
        {error && (
          <SectionMessage appearance="error" title="SpecGuard Error">
            <Text>{error}</Text>
          </SectionMessage>
        )}

        {remediationCreated && (
          <SectionMessage
            appearance="success"
            title={`Remediation Ticket Created: ${remediationCreated.createdKey}`}
          >
            <Text>{remediationCreated.summary}</Text>
          </SectionMessage>
        )}

        <Stack space="space.075">
          <Inline space="space.075" alignBlock="center" shouldWrap rowSpace="space.050">
            <Text>
              <Strong>
                {`${allDocs.length} Linked ${allDocs.length === 1 ? 'Spec' : 'Specs'}`}
              </Strong>
            </Text>
            {state && (
              <Lozenge appearance={state.auditLevel === 'ROVO_AUDITED' ? 'new' : 'default'}>
                {state.auditLevel === 'ROVO_AUDITED' ? 'Rovo Audited' : 'Auto-CQL'}
              </Lozenge>
            )}
            {state && state.syncedTarget !== 'NONE' && (
              <Lozenge appearance="success">
                {state.syncedTarget === 'CUSTOM_FIELD' ? 'Synced (Field)' : 'Synced'}
              </Lozenge>
            )}
            {state?.issueStatusName && (
              <Lozenge
                appearance={
                  state.issueStatusCategory === 'done' ? 'success' : 'inprogress'
                }
              >
                {state.issueStatusName}
              </Lozenge>
            )}
          </Inline>

          <Inline space="space.050" shouldWrap rowSpace="space.050">
            {rovoAvailable ? (
              <Button
                appearance="primary"
                isDisabled={busy}
                onClick={handleRovoAudit}
              >
                Rovo Audit
              </Button>
            ) : (
              <Button
                appearance="primary"
                isDisabled={busy}
                onClick={() => runRpcUpdate('rescanIssue', {}, 'Re-scan failed.')}
              >
                Re-scan
              </Button>
            )}
            {rovoAvailable && (
              <Button
                appearance="default"
                isDisabled={busy}
                onClick={() => runRpcUpdate('rescanIssue', {}, 'Re-scan failed.')}
              >
                Re-scan
              </Button>
            )}
            <Button
              appearance="subtle"
              isDisabled={busy}
              onClick={() => setShowPicker((prev) => !prev)}
            >
              {showPicker ? 'Close Search' : '+ Spec'}
            </Button>
            <Button
              appearance="subtle"
              isDisabled={busy}
              onClick={() => setShowCustomForm((prev) => !prev)}
            >
              {showCustomForm ? 'Close Rule' : '+ Rule'}
            </Button>
            <Button
              appearance="subtle"
              onClick={() => setShowMcpModal(true)}
            >
              MCP
            </Button>
          </Inline>
        </Stack>

        {showPicker && resolvedProject && (
          <AddSpecPicker
            projectKey={resolvedProject}
            linkedPageIds={allDocs.map((d) => d.pageId)}
            busy={busy}
            onPin={async (pageId) => {
              await runRpcUpdate('pinDoc', { pageId }, 'Failed to attach spec.');
              setShowPicker(false);
              setExpandedIds((prev) => new Set([...prev, pageId]));
            }}
          />
        )}

        <CustomRulesSection
          customRules={state?.customRules ?? []}
          showForm={showCustomForm}
          busy={busy}
          onAdd={async (ruleType, text) => {
            await runRpcUpdate(
              'addCustomRule',
              { ruleType, text },
              'Failed to add custom rule.'
            );
            setShowCustomForm(false);
          }}
          onToggle={(ruleId, enabled) =>
            void runRpcUpdate(
              'toggleCustomRule',
              { ruleId, enabled },
              'Failed to update custom rule.'
            )
          }
          onDelete={(ruleId) =>
            void runRpcUpdate(
              'deleteCustomRule',
              { ruleId },
              'Failed to delete custom rule.'
            )
          }
        />

        {state && (
          <AlertBanner
            docs={allDocs}
            conflicts={state.conflicts}
            disabledRules={state.disabledRules}
            ruleWaivers={state.ruleWaivers}
            isImplemented={isTicketImplemented(state)}
            issueStatusName={state.issueStatusName}
            latestComplianceReport={state.latestComplianceReport}
            busy={busy}
            rovoAvailable={rovoAvailable}
            onDismissOutdated={() =>
              void runRpcUpdate(
                'dismissOutdatedDocs',
                {},
                'Failed to dismiss outdated specs.'
              )
            }
            onRescan={() =>
              void runRpcUpdate('rescanIssue', {}, 'Re-scan failed.')
            }
            onRovoAudit={() => void handleRovoAudit()}
            onResolveConflict={(conflictId) =>
              void runRpcUpdate(
                'resolveConflict',
                { conflictId },
                'Failed to resolve conflict.'
              )
            }
            onCreateRemediation={(pageId) => void handleCreateRemediation(pageId)}
          />
        )}

        {state?.latestComplianceReport && (
          <ComplianceReportCard
            report={state.latestComplianceReport}
            isOutdated={isComplianceReportOutdated(state)}
          />
        )}

        {state && allDocs.length === 0 ? (
          <SectionMessage appearance="information" title="No Linked Specifications">
            <Stack space="space.075">
              {data?.settings.spaces.length === 0 ? (
                <Text>
                  No Confluence spaces are bound to {resolvedProject} yet. Open Project
                  Settings → SpecGuard Settings to pick your Confluence spaces (or run
                  1-Click Full Demo Setup), or click &quot;Add Spec&quot; above to
                  attach a page manually.
                </Text>
              ) : (
                <Text>
                  No matching Confluence specs were found in spaces (
                  {data?.settings.spaces.join(', ')}) for labels (
                  {data?.settings.labels.join(', ')}). Click &quot;Add Spec&quot; to
                  attach one manually or adjust labels/presets in SpecGuard Settings.
                </Text>
              )}
            </Stack>
          </SectionMessage>
        ) : (
          <Stack space="space.100">
            {allDocs.map((doc) => (
              <SpecCard
                key={doc.pageId}
                doc={doc}
                conflicts={state?.conflicts ?? []}
                docTitlesById={docTitlesById}
                disabledRules={state?.disabledRules}
                ruleWaivers={state?.ruleWaivers}
                expanded={expandedIds.has(doc.pageId)}
                busy={busy}
                onToggleExpand={handleToggleExpand}
                onToggleRule={(pageId, ruleType, ruleText, enabled, options) =>
                  void runRpcUpdate(
                    'toggleRule',
                    {
                      pageId,
                      ruleType,
                      ruleText,
                      enabled,
                      reason: options?.reason,
                      expiresInDays: options?.expiresInDays,
                      createFollowUpTicket: options?.createFollowUpTicket,
                    },
                    'Failed to toggle rule.'
                  )
                }
                onRemove={(pageId) =>
                  void runRpcUpdate('removeDoc', { pageId }, 'Failed to remove spec.')
                }
              />
            ))}
          </Stack>
        )}

        <McpSetupModal
          isOpen={showMcpModal}
          issueKey={issueKey}
          agentContextPreview={data?.agentContextPreview}
          onClose={() => setShowMcpModal(false)}
        />
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanelApp />
  </React.StrictMode>
);
