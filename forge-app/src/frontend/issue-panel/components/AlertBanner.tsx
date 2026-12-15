import React from 'react';
import { Button, SectionMessage, Stack, Strong, Text } from '@forge/react';
import type { ConflictAlert, MatchedDocResult } from '../../../shared/types';

interface AlertBannerProps {
  docs: MatchedDocResult[];
  conflicts: ConflictAlert[];
  busy: boolean;
  onDismissOutdated: () => void;
  onRescan: () => void;
}

export const AlertBanner: React.FC<AlertBannerProps> = ({
  docs,
  conflicts,
  busy,
  onDismissOutdated,
  onRescan,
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
          <Stack space="space.050">
            <Text>{alert.summary}</Text>
            <Text>
              <Strong>Tip:</Strong> Uncheck the conflicting rule on one spec card below
              to grant a ticket exception and clear this conflict.
            </Text>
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
          appearance="information"
          title="Confluence Spec Updated"
        >
          <Stack space="space.075">
            {staleDocs.map((doc) => (
              <Text key={doc.pageId}>
                {`${doc.title} changed in Confluence (v${doc.pageVersion} → v${doc.latestPageVersion}).`}
              </Text>
            ))}
            <Button appearance="subtle" isDisabled={busy} onClick={onRescan}>
              Sync Latest Version
            </Button>
          </Stack>
        </SectionMessage>
      )}
    </Stack>
  );
};
