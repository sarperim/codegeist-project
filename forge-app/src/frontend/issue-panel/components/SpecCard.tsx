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
import {
  getConflictingRuleMapForDoc,
  getEffectiveDocRules,
  isRuleDisabled,
  makeRuleKey,
} from '../../../shared/rules';
import type { ConflictAlert, MatchedDocResult } from '../../../shared/types';

interface SpecCardProps {
  doc: MatchedDocResult;
  conflicts: ConflictAlert[];
  docTitlesById: Record<string, string>;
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

const conflictCardStyle = xcss({
  padding: 'space.150',
  borderWidth: 'border.width.selected',
  borderStyle: 'solid',
  borderColor: 'color.border.danger',
  borderRadius: 'border.radius',
});

const conflictRuleStyle = xcss({
  padding: 'space.100',
  backgroundColor: 'color.background.danger',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border.danger',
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
  conflicts,
  docTitlesById,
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
  const docHighConflicts = conflicts.filter(
    (c) => c.severity === 'HIGH' && c.pageIds.includes(doc.pageId)
  );
  const hasHighConflict = docHighConflicts.length > 0;
  const conflictedRuleMap = getConflictingRuleMapForDoc(
    doc,
    conflicts,
    disabledRules
  );

  const renderRuleRow = (
    ruleType: 'MUST' | 'MUST_NOT',
    rule: string,
    idx: number
  ): React.ReactElement => {
    const checked = !isRuleDisabled(disabledRules, doc.pageId, ruleType, rule);
    const matchingConflicts = checked
      ? conflictedRuleMap.get(makeRuleKey(ruleType, rule))
      : undefined;

    const checkbox = (
      <Checkbox
        key={`${ruleType}-${idx}`}
        label={rule}
        isChecked={checked}
        isDisabled={busy}
        onChange={(e) =>
          onToggleRule(doc.pageId, ruleType, rule, Boolean(e.target?.checked))
        }
      />
    );

    if (!matchingConflicts || matchingConflicts.length === 0) {
      return checkbox;
    }

    const otherTitles = Array.from(
      new Set(
        matchingConflicts
          .flatMap((c) => c.pageIds)
          .filter((pid) => pid !== doc.pageId)
          .map((pid) => docTitlesById[pid] ?? `Page ${pid}`)
      )
    );
    const conflictNote =
      otherTitles.length > 0
        ? `Conflicts with ${otherTitles.join(', ')} — uncheck to waive`
        : 'Conflicting rule — uncheck to waive';

    return (
      <Box key={`${ruleType}-${idx}`} xcss={conflictRuleStyle}>
        <Stack space="space.050">
          <Inline space="space.075" alignBlock="center">
            <Lozenge appearance="removed" isBold>
              CONFLICT
            </Lozenge>
            <Text>{conflictNote}</Text>
          </Inline>
          {checkbox}
        </Stack>
      </Box>
    );
  };

  return (
    <Box xcss={hasHighConflict ? conflictCardStyle : cardStyle}>
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.075" alignBlock="center">
            <Lozenge appearance="inprogress">{doc.docType}</Lozenge>
            <Lozenge appearance={getStatusAppearance(doc.lifecycleStatus)}>
              {doc.lifecycleStatus}
            </Lozenge>
            <Lozenge appearance="default">{`${doc.confidence}%`}</Lozenge>
            <Lozenge appearance="new">{getSourceLabel(doc.source)}</Lozenge>
            {hasHighConflict && (
              <Lozenge appearance="removed" isBold>
                CONFLICT
              </Lozenge>
            )}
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
                {doc.mustRules.map((rule, idx) => renderRuleRow('MUST', rule, idx))}
              </Stack>
            )}

            {doc.mustNotRules.length > 0 && (
              <Stack space="space.050">
                <Text>
                  <Strong>MUST NOT (uncheck to waive for this ticket):</Strong>
                </Text>
                {doc.mustNotRules.map((rule, idx) =>
                  renderRuleRow('MUST_NOT', rule, idx)
                )}
              </Stack>
            )}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};
