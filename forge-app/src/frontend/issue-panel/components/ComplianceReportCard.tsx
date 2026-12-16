import React, { useState } from 'react';
import {
  Box,
  Button,
  Inline,
  Lozenge,
  Stack,
  Strong,
  Text,
  xcss,
} from '@forge/react';
import type { ComplianceCheckResult, ComplianceReport } from '../../../shared/types';

interface ComplianceReportCardProps {
  report: ComplianceReport;
  isOutdated?: boolean;
}

const reportCardStyle = xcss({
  padding: 'space.150',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  borderRadius: 'border.radius',
});

function getReportAppearance(
  status: ComplianceReport['overallStatus']
): 'success' | 'removed' | 'moved' {
  switch (status) {
    case 'PASSED':
      return 'success';
    case 'FAILED':
      return 'removed';
    default:
      return 'moved';
  }
}

function getCheckAppearance(
  status: ComplianceCheckResult['status']
): 'success' | 'removed' | 'moved' {
  switch (status) {
    case 'PASS':
      return 'success';
    case 'FAIL':
      return 'removed';
    default:
      return 'moved';
  }
}

export const ComplianceReportCard: React.FC<ComplianceReportCardProps> = ({
  report,
  isOutdated = false,
}) => {
  const [expanded, setExpanded] = useState(report.overallStatus === 'FAILED');

  return (
    <Box xcss={reportCardStyle}>
      <Stack space="space.075">
        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.075" alignBlock="center">
            <Text>
              <Strong>Agent Verification</Strong>
            </Text>
            <Lozenge appearance={getReportAppearance(report.overallStatus)} isBold>
              {report.overallStatus}
            </Lozenge>
            {isOutdated && (
              <Lozenge appearance="moved" isBold>
                OUTDATED (SPEC CHANGED)
              </Lozenge>
            )}
            <Lozenge appearance="new">{report.agentName}</Lozenge>
            <Lozenge appearance="default">
              {`${report.passCount} pass · ${report.failCount} fail · ${report.waivedCount} waived`}
            </Lozenge>
          </Inline>
          <Button appearance="subtle" onClick={() => setExpanded((p) => !p)}>
            {expanded ? 'Hide Evidence' : `Evidence (${report.checks.length})`}
          </Button>
        </Inline>

        <Text>
          {`${report.summary} (${report.submittedAt.slice(0, 10)})`}
        </Text>

        {expanded && report.checks.length > 0 && (
          <Stack space="space.050">
            {report.checks.map((check, idx) => (
              <Inline key={`check-${idx}`} space="space.075" alignBlock="center">
                <Lozenge appearance={getCheckAppearance(check.status)}>
                  {check.status}
                </Lozenge>
                <Text>
                  <Strong>{check.ruleText}</Strong> — {check.evidence}
                </Text>
              </Inline>
            ))}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};
