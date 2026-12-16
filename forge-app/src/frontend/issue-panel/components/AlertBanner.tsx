import React from 'react';
import { Button, Inline, SectionMessage, Stack, Strong, Text } from '@forge/react';
import {
  getExpiredWaivers,
  hasDocDrift,
  hasRuleLevelChanges,
} from '../../../shared/rules';
import type {
  ComplianceReport,
  ConflictAlert,
  MatchedDocResult,
  RuleWaiverRecord,
} from '../../../shared/types';

interface AlertBannerProps {
  docs: MatchedDocResult[];
  conflicts: ConflictAlert[];
  disabledRules?: Record<string, string[]>;
  ruleWaivers?: Record<string, RuleWaiverRecord[]>;
  isImplemented: boolean;
  issueStatusName?: string;
  latestComplianceReport?: ComplianceReport;
  busy: boolean;
  rovoAvailable: boolean;
  onDismissOutdated: () => void;
  onRescan: () => void;
  onRovoAudit: () => void;
  onResolveConflict: (conflictId: string) => void;
  onCreateRemediation: (pageId: string) => void;
}

export const AlertBanner: React.FC<AlertBannerProps> = ({
  docs,
  conflicts,
  disabledRules,
  ruleWaivers,
  isImplemented,
  issueStatusName,
  latestComplianceReport,
  busy,
  rovoAvailable,
  onDismissOutdated,
  onRescan,
  onRovoAudit,
  onResolveConflict,
  onCreateRemediation,
}) => {
  const highConflicts = conflicts.filter((c) => c.severity === 'HIGH');
  const outdatedDocs = docs.filter(
    (d) => d.lifecycleStatus === 'DEPRECATED' || d.lifecycleStatus === 'SUPERSEDED'
  );
  const staleDocs = docs.filter((d) => hasDocDrift(d));
  const expiredWaivers = getExpiredWaivers({ docs, disabledRules, ruleWaivers });
  const verifiedFiles = Array.from(
    new Set(
      (latestComplianceReport?.checks ?? [])
        .map((c) => c.evidence?.trim())
        .filter((ev): ev is string => Boolean(ev))
    )
  ).slice(0, 4);

  if (
    highConflicts.length === 0 &&
    outdatedDocs.length === 0 &&
    staleDocs.length === 0 &&
    expiredWaivers.length === 0
  ) {
    return null;
  }

  return (
    <Stack space="space.100">
      {highConflicts.map((alert) => (
        <SectionMessage
          key={alert.id}
          appearance="error"
          title={`Conflicting Specifications (${alert.detectedBy})`}
        >
          <Stack space="space.075">
            <Text>{alert.summary}</Text>
            {alert.recommendation && <Text>{alert.recommendation}</Text>}
            <Text>
              <Strong>Tip:</Strong> Uncheck the red-highlighted conflicting rule on one
              spec card below to grant a ticket exception, or mark this conflict resolved.
            </Text>
            <Button
              appearance="subtle"
              isDisabled={busy}
              onClick={() => onResolveConflict(alert.id)}
            >
              Mark Resolved
            </Button>
          </Stack>
        </SectionMessage>
      ))}

      {expiredWaivers.length > 0 && (
        <SectionMessage
          appearance="error"
          title={`Expired Rule Waivers (${expiredWaivers.length})`}
        >
          <Stack space="space.050">
            {expiredWaivers.map((ew, idx) => (
              <Text key={`ew-${ew.pageId}-${idx}`}>
                {`${ew.docTitle} (${ew.waiver.ruleType}: ${ew.waiver.ruleText}) expired on ${ew.waiver.expiresAt?.slice(0, 10)}. Re-check the rule below to enforce or grant a renewed waiver.`}
              </Text>
            ))}
          </Stack>
        </SectionMessage>
      )}

      {outdatedDocs.length > 0 && (
        <SectionMessage
          appearance="warning"
          title={`Outdated Specification Warning (${outdatedDocs.length})`}
        >
          <Stack space="space.075">
            {outdatedDocs.map((doc) => (
              <Text key={doc.pageId}>
                {`${doc.title} is ${doc.lifecycleStatus}${doc.supersededByRef ? ` (superseded by ${doc.supersededByRef})` : ''}.`}
              </Text>
            ))}
            <Button
              appearance="subtle"
              isDisabled={busy}
              onClick={onDismissOutdated}
            >
              Dismiss Outdated Spec(s)
            </Button>
          </Stack>
        </SectionMessage>
      )}

      {staleDocs.length > 0 && (
        <SectionMessage
          appearance={isImplemented ? 'error' : 'warning'}
          title={
            isImplemented
              ? `Shipped Feature Drift Detected (${staleDocs.length})`
              : `Spec Drift Detected (${staleDocs.length})`
          }
        >
          <Stack space="space.075">
            {isImplemented && (
              <Text>
                <Strong>
                  {`This ticket is already implemented (${issueStatusName ?? 'Verified'}),`}
                </Strong>{' '}
                but linked Confluence requirements changed after approval. Previously
                shipped code may violate the updated spec.
              </Text>
            )}
            {staleDocs.map((doc) => {
              const diff = doc.driftDiff;
              const addedRules = [
                ...(diff?.addedMust ?? []).map((r) => `+ Added MUST: ${r}`),
                ...(diff?.addedMustNot ?? []).map((r) => `+ Added MUST NOT: ${r}`),
              ].slice(0, 3);
              const removedRules = [
                ...(diff?.removedMust ?? []).map((r) => `- Removed MUST: ${r}`),
                ...(diff?.removedMustNot ?? []).map((r) => `- Removed MUST NOT: ${r}`),
              ].slice(0, 3);

              return (
                <Stack key={doc.pageId} space="space.025">
                  <Text>
                    <Strong>
                      {`${doc.title} was updated in Confluence (v${doc.pageVersion} → v${doc.latestPageVersion}).`}
                    </Strong>
                  </Text>
                  {diff && !hasRuleLevelChanges(diff) && (
                    <Text>
                      Editorial update (no MUST/MUST NOT rule changes detected).
                    </Text>
                  )}
                  {addedRules.map((line, i) => (
                    <Text key={`add-${doc.pageId}-${i}`}>{line}</Text>
                  ))}
                  {removedRules.map((line, i) => (
                    <Text key={`rem-${doc.pageId}-${i}`}>{line}</Text>
                  ))}
                </Stack>
              );
            })}
            {isImplemented && verifiedFiles.length > 0 && (
              <Text>
                <Strong>Previously verified code:</Strong>{' '}
                {verifiedFiles.join(', ')}
              </Text>
            )}
            <Inline space="space.075">
              {isImplemented && (
                <Button
                  appearance="primary"
                  isDisabled={busy}
                  onClick={() => onCreateRemediation(staleDocs[0].pageId)}
                >
                  Create Remediation Ticket
                </Button>
              )}
              <Button appearance="subtle" isDisabled={busy} onClick={onRescan}>
                Sync Latest Version
              </Button>
              {rovoAvailable && (
                <Button appearance="subtle" isDisabled={busy} onClick={onRovoAudit}>
                  Re-Audit with Rovo
                </Button>
              )}
            </Inline>
          </Stack>
        </SectionMessage>
      )}
    </Stack>
  );
};
