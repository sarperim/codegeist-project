import React from 'react';
import {
  Box,
  Button,
  Inline,
  Link,
  Lozenge,
  Stack,
  Strong,
  Text,
  xcss,
} from '@forge/react';
import type { MatchedDocResult } from '../../../shared/types';

interface SpecCardProps {
  doc: MatchedDocResult;
  busy: boolean;
  onRemove: (pageId: string) => void;
}

const cardStyle = xcss({
  padding: 'space.150',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  borderRadius: 'border.radius',
});

function getStatusAppearance(
  status: MatchedDocResult['lifecycleStatus']
): 'success' | 'removed' | 'moved' | 'default' {
  switch (status) {
    case 'ACTIVE':
      return 'success';
    case 'DEPRECATED':
    case 'SUPERSEDED':
      return 'removed';
    case 'DRAFT':
      return 'moved';
    default:
      return 'default';
  }
}

function getSourceLabel(source: MatchedDocResult['source']): string {
  switch (source) {
    case 'ROVO_AUDIT':
      return 'Rovo Audited';
    case 'MANUAL_PIN':
      return 'Pinned';
    default:
      return 'Auto-CQL';
  }
}

export const SpecCard: React.FC<SpecCardProps> = ({ doc, busy, onRemove }) => {
  return (
    <Box xcss={cardStyle}>
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance="inprogress">{doc.docType}</Lozenge>
            <Lozenge appearance={getStatusAppearance(doc.lifecycleStatus)}>
              {doc.lifecycleStatus}
            </Lozenge>
            <Lozenge appearance="default">{`${doc.confidence}% match`}</Lozenge>
            <Lozenge appearance="new">{getSourceLabel(doc.source)}</Lozenge>
          </Inline>
          <Button
            appearance="subtle"
            isDisabled={busy}
            onClick={() => onRemove(doc.pageId)}
          >
            Remove
          </Button>
        </Inline>

        <Link href={doc.url} openNewTab>
          {doc.title}
        </Link>

        <Text>
          <Strong>Page ID:</Strong> {doc.pageId} · <Strong>Space:</Strong>{' '}
          {doc.spaceKey}
        </Text>

        {doc.mustRules.length > 0 && (
          <Stack space="space.025">
            <Text>
              <Strong>MUST:</Strong>
            </Text>
            {doc.mustRules.map((rule, idx) => (
              <Text key={`must-${idx}`}>{`• ${rule}`}</Text>
            ))}
          </Stack>
        )}

        {doc.mustNotRules.length > 0 && (
          <Stack space="space.025">
            <Text>
              <Strong>MUST NOT:</Strong>
            </Text>
            {doc.mustNotRules.map((rule, idx) => (
              <Text key={`mustnot-${idx}`}>{`• ${rule}`}</Text>
            ))}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};
