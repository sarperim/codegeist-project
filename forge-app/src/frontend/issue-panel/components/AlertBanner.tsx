import React from 'react';
import { Button, Inline, SectionMessage, Stack, Strong, Text } from '@forge/react';
import type { ConflictAlert, MatchedDocResult } from '../../../shared/types';

interface AlertBannerProps {
  docs: MatchedDocResult[];
  conflicts: ConflictAlert[];
  busy: boolean;
  rovoAvailable: boolean;
  onDismissOutdated: () => void;
  onRescan: () => void;
  onRovoAudit: () => void;
  onResolveConflict: (conflictId: string) => void;
}

export const AlertBanner: React.FC<AlertBannerProps> = ({
  docs,
  conflicts,
  busy,
  rovoAvailable,
  onDismissOutdated,
  onRescan,
  onRovoAudit,
  onResolveConflict,
}) => {
  const highConflicts = conflicts.filter((c) => c.severity === 'HIGH');
  const outdatedDocs = docs.filter(
    (d) => d.lifecycleStatus === 'DEPRECATED' || d.lifecycleStatus === 'SUPERSEDED'
  );
  const staleDocs = docs.filter(
    (d) => d.latestPageVersion && d.pageVersion && d.latestPageVersion > d.pageVersion
  );

  if (
    highConflicts.length === 0 &&
    outdatedDocs.length === 0 &&
    staleDocs.length === 0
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
          appearance="warning"
          title={`Spec Drift Detected (${staleDocs.length})`}
        >
          <Stack space="space.075">
            {staleDocs.map((doc) => (
              <Text key={doc.pageId}>
                {`${doc.title} was updated in Confluence after approval (v${doc.pageVersion} → v${doc.latestPageVersion}).`}
              </Text>
            ))}
            <Inline space="space.075">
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
