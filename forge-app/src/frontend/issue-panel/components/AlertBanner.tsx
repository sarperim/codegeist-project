import React from 'react';
import { SectionMessage, Stack, Strong, Text } from '@forge/react';
import type { ConflictAlert } from '../../../shared/types';

interface AlertBannerProps {
  conflicts: ConflictAlert[];
}

export const AlertBanner: React.FC<AlertBannerProps> = ({ conflicts }) => {
  if (conflicts.length === 0) {
    return null;
  }

  const highConflicts = conflicts.filter((c) => c.severity === 'HIGH');
  const warnings = conflicts.filter((c) => c.severity !== 'HIGH');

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
              <Strong>Action:</Strong> {alert.recommendation}
            </Text>
          </Stack>
        </SectionMessage>
      ))}

      {warnings.map((alert) => (
        <SectionMessage
          key={alert.id}
          appearance="warning"
          title="Outdated Specification Warning"
        >
          <Stack space="space.050">
            <Text>{alert.summary}</Text>
            <Text>{alert.recommendation}</Text>
          </Stack>
        </SectionMessage>
      ))}
    </Stack>
  );
};
