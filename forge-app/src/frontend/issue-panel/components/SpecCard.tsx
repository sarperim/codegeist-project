import React from 'react';
import {
  Box,
  Button,
  Checkbox,
  Inline,
  Link,
  Lozenge,
  Stack,
  Strong,
  Text,
  xcss,
} from '@forge/react';
import { getEffectiveDocRules, isRuleDisabled } from '../../../shared/rules';
import type { MatchedDocResult } from '../../../shared/types';

interface SpecCardProps {
  doc: MatchedDocResult;
  disabledRules?: Record<string, string[]>;
  expanded: boolean;
  busy: boolean;
  onToggleExpand: (pageId: string) => void;
  onToggleRule: (
    pageId: string,
    ruleType: 'MUST' | 'MUST_NOT',
    ruleText: string,
    enabled: boolean
  ) => void;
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

export const SpecCard: React.FC<SpecCardProps> = ({
  doc,
  disabledRules,
  expanded,
  busy,
  onToggleExpand,
  onToggleRule,
  onRemove,
}) => {
  const eff = getEffectiveDocRules(doc, disabledRules);
  const totalRules = doc.mustRules.length + doc.mustNotRules.length;
  const activeRules = eff.activeMust.length + eff.activeMustNot.length;
  const waivedCount = totalRules - activeRules;
  const isStale = Boolean(
    doc.latestPageVersion &&
      doc.pageVersion &&
      doc.latestPageVersion > doc.pageVersion
  );

  return (
    <Box xcss={cardStyle}>
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.075" alignBlock="center">
            <Lozenge appearance="inprogress">{doc.docType}</Lozenge>
            <Lozenge appearance={getStatusAppearance(doc.lifecycleStatus)}>
              {doc.lifecycleStatus}
            </Lozenge>
            <Lozenge appearance="default">{`${doc.confidence}%`}</Lozenge>
            <Lozenge appearance="new">{getSourceLabel(doc.source)}</Lozenge>
            {totalRules > 0 && (
              <Lozenge appearance={waivedCount > 0 ? 'moved' : 'default'}>
                {waivedCount > 0
                  ? `${activeRules}/${totalRules} rules (${waivedCount} waived)`
                  : `${activeRules}/${totalRules} rules`}
              </Lozenge>
            )}
            {isStale && (
              <Lozenge appearance="moved">
                {`v${doc.pageVersion} → v${doc.latestPageVersion}`}
              </Lozenge>
            )}
          </Inline>

          <Inline space="space.050">
            <Button
              appearance="subtle"
              onClick={() => onToggleExpand(doc.pageId)}
            >
              {expanded ? 'Collapse' : 'Rules'}
            </Button>
            <Button
              appearance="subtle"
              isDisabled={busy}
              onClick={() => onRemove(doc.pageId)}
            >
              Remove
            </Button>
          </Inline>
        </Inline>

        <Link href={doc.url} openNewTab>
          {doc.title}
        </Link>

        {expanded && (
          <Stack space="space.100">
            <Text>
              <Strong>Page ID:</Strong> {doc.pageId} · <Strong>Space:</Strong>{' '}
              {doc.spaceKey}
            </Text>

            {doc.mustRules.length > 0 && (
              <Stack space="space.050">
                <Text>
                  <Strong>MUST (uncheck to waive for this ticket):</Strong>
                </Text>
                {doc.mustRules.map((rule, idx) => {
                  const checked = !isRuleDisabled(
                    disabledRules,
                    doc.pageId,
                    'MUST',
                    rule
                  );
                  return (
                    <Checkbox
                      key={`must-${idx}`}
                      label={rule}
                      isChecked={checked}
                      isDisabled={busy}
                      onChange={(e) =>
                        onToggleRule(
                          doc.pageId,
                          'MUST',
                          rule,
                          Boolean(e.target?.checked)
                        )
                      }
                    />
                  );
                })}
              </Stack>
            )}

            {doc.mustNotRules.length > 0 && (
              <Stack space="space.050">
                <Text>
                  <Strong>MUST NOT (uncheck to waive for this ticket):</Strong>
                </Text>
                {doc.mustNotRules.map((rule, idx) => {
                  const checked = !isRuleDisabled(
                    disabledRules,
                    doc.pageId,
                    'MUST_NOT',
                    rule
                  );
                  return (
                    <Checkbox
                      key={`mustnot-${idx}`}
                      label={rule}
                      isChecked={checked}
                      isDisabled={busy}
                      onChange={(e) =>
                        onToggleRule(
                          doc.pageId,
                          'MUST_NOT',
                          rule,
                          Boolean(e.target?.checked)
                        )
                      }
                    />
                  );
                })}
              </Stack>
            )}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};
