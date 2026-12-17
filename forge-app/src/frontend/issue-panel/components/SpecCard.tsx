import React, { useState } from 'react';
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
  Textfield,
  xcss,
} from '@forge/react';
import { DEFAULT_WAIVER_EXPIRY_DAYS, formatDocTypeLabel } from '../../../shared/constants';
import {
  getConflictingRuleMapForDoc,
  getEffectiveDocRules,
  isRuleDisabled,
  isWaiverExpired,
  makeRuleKey,
} from '../../../shared/rules';
import type {
  ConflictAlert,
  MatchedDocResult,
  RuleWaiverRecord,
} from '../../../shared/types';

interface SpecCardProps {
  doc: MatchedDocResult;
  conflicts: ConflictAlert[];
  docTitlesById: Record<string, string>;
  disabledRules?: Record<string, string[]>;
  ruleWaivers?: Record<string, RuleWaiverRecord[]>;
  expanded: boolean;
  busy: boolean;
  onToggleExpand: (pageId: string) => void;
  onToggleRule: (
    pageId: string,
    ruleType: 'MUST' | 'MUST_NOT',
    ruleText: string,
    enabled: boolean,
    options?: {
      reason?: string;
      expiresInDays?: number;
      createFollowUpTicket?: boolean;
    }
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

const waivedRuleStyle = xcss({
  padding: 'space.075',
  backgroundColor: 'color.background.warning',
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
  conflicts,
  docTitlesById,
  disabledRules,
  ruleWaivers,
  expanded,
  busy,
  onToggleExpand,
  onToggleRule,
  onRemove,
}) => {
  const [pendingWaiver, setPendingWaiver] = useState<{
    ruleType: 'MUST' | 'MUST_NOT';
    ruleText: string;
    key: string;
  } | null>(null);
  const [waiverReason, setWaiverReason] = useState('');
  const [expiresIn14d, setExpiresIn14d] = useState(true);
  const [createFollowUp, setCreateFollowUp] = useState(false);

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
  const pageWaivers = ruleWaivers?.[doc.pageId] ?? [];

  const renderRuleRow = (
    ruleType: 'MUST' | 'MUST_NOT',
    rule: string,
    idx: number
  ): React.ReactElement => {
    const ruleKey = makeRuleKey(ruleType, rule);
    const checked = !isRuleDisabled(disabledRules, doc.pageId, ruleType, rule);
    const waiverRecord = !checked
      ? pageWaivers.find((w) => w.ruleKey === ruleKey)
      : undefined;
    const isPendingThis = pendingWaiver?.key === ruleKey;
    const matchingConflicts = checked ? conflictedRuleMap.get(ruleKey) : undefined;

    const handleCheckboxChange = (nextChecked: boolean): void => {
      if (nextChecked) {
        setPendingWaiver(null);
        setWaiverReason('');
        onToggleRule(doc.pageId, ruleType, rule, true);
      } else {
        setPendingWaiver({ ruleType, ruleText: rule, key: ruleKey });
        setWaiverReason('');
        setExpiresIn14d(true);
        setCreateFollowUp(false);
      }
    };

    const checkbox = (
      <Checkbox
        key={`${ruleType}-${idx}`}
        label={rule}
        isChecked={checked}
        isDisabled={busy}
        onChange={(e) => handleCheckboxChange(Boolean(e.target?.checked))}
      />
    );

    const waiverPrompt = isPendingThis ? (
      <Box padding="space.075">
        <Stack space="space.050">
          <Text>
            <Strong>Waiver Reason Required (recorded in ticket audit trail):</Strong>
          </Text>
          <Textfield
            name={`waiver-reason-${idx}`}
            placeholder="e.g. Webhooks are exempt from GraphQL-only gateway per ADR-003"
            value={waiverReason}
            onChange={(e) => setWaiverReason(String(e.target?.value ?? ''))}
          />
          <Checkbox
            label={`Temporary waiver — expires in ${DEFAULT_WAIVER_EXPIRY_DAYS} days`}
            isChecked={expiresIn14d}
            onChange={(e) => setExpiresIn14d(Boolean(e.target?.checked))}
          />
          <Checkbox
            label="Auto-create Tech Debt follow-up Jira ticket"
            isChecked={createFollowUp}
            onChange={(e) => setCreateFollowUp(Boolean(e.target?.checked))}
          />
          <Inline space="space.075">
            <Button
              appearance="primary"
              isDisabled={busy || !waiverReason.trim()}
              onClick={() => {
                onToggleRule(doc.pageId, ruleType, rule, false, {
                  reason: waiverReason.trim(),
                  expiresInDays: expiresIn14d ? DEFAULT_WAIVER_EXPIRY_DAYS : undefined,
                  createFollowUpTicket: createFollowUp,
                });
                setPendingWaiver(null);
                setWaiverReason('');
              }}
            >
              Confirm Waiver
            </Button>
            <Button
              appearance="subtle"
              isDisabled={busy}
              onClick={() => {
                setPendingWaiver(null);
                setWaiverReason('');
              }}
            >
              Cancel
            </Button>
          </Inline>
        </Stack>
      </Box>
    ) : null;

    const waiverAuditLine = waiverRecord ? (
      <Text>
        {`Waived by ${waiverRecord.waivedByName ?? waiverRecord.waivedByAccountId} · ${waiverRecord.waivedAt.slice(0, 10)} · "${waiverRecord.reason}"`}
      </Text>
    ) : null;

    if (!matchingConflicts || matchingConflicts.length === 0) {
      const expired = waiverRecord ? isWaiverExpired(waiverRecord) : false;
      if (!checked && !waiverPrompt) {
        return (
          <Box key={`${ruleType}-${idx}`} xcss={waivedRuleStyle}>
            <Stack space="space.050">
              <Inline space="space.075" alignBlock="center">
                <Lozenge appearance={expired ? 'removed' : 'moved'} isBold={expired}>
                  {expired ? 'WAIVER EXPIRED' : 'WAIVED'}
                </Lozenge>
                {waiverRecord?.expiresAt && (
                  <Lozenge appearance={expired ? 'removed' : 'default'}>
                    {expired
                      ? `Expired ${waiverRecord.expiresAt.slice(0, 10)}`
                      : `Expires ${waiverRecord.expiresAt.slice(0, 10)}`}
                  </Lozenge>
                )}
                {waiverRecord?.followUpIssueKey && (
                  <Lozenge appearance="new">
                    {`Follow-up: ${waiverRecord.followUpIssueKey}`}
                  </Lozenge>
                )}
                <Text>
                  {waiverRecord
                    ? `By ${waiverRecord.waivedByName ?? waiverRecord.waivedByAccountId} · ${waiverRecord.waivedAt.slice(0, 10)}`
                    : 'Waived for this ticket'}
                </Text>
              </Inline>
              {checkbox}
              {waiverRecord?.reason && (
                <Text>{`Reason: "${waiverRecord.reason}"`}</Text>
              )}
            </Stack>
          </Box>
        );
      }
      if (!waiverPrompt && !waiverAuditLine) {
        return checkbox;
      }
      return (
        <Stack key={`${ruleType}-${idx}`} space="space.050">
          {checkbox}
          {waiverPrompt}
          {waiverAuditLine}
        </Stack>
      );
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
          <Inline space="space.075" alignBlock="center" shouldWrap>
            <Lozenge appearance="removed" isBold>
              CONFLICT
            </Lozenge>
            <Text>{conflictNote}</Text>
          </Inline>
          {checkbox}
          {waiverPrompt}
        </Stack>
      </Box>
    );
  };

  return (
    <Box xcss={hasHighConflict ? conflictCardStyle : cardStyle}>
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center" shouldWrap rowSpace="space.050">
          <Inline space="space.050" alignBlock="center" shouldWrap rowSpace="space.050">
            <Lozenge appearance="inprogress">{formatDocTypeLabel(doc.docType)}</Lozenge>
            {doc.lifecycleStatus !== 'ACTIVE' && (
              <Lozenge appearance={getStatusAppearance(doc.lifecycleStatus)}>
                {doc.lifecycleStatus}
              </Lozenge>
            )}
            <Lozenge appearance="default">{`${doc.confidence}% match`}</Lozenge>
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
                {`Spec Drift: v${doc.pageVersion} → v${doc.latestPageVersion}`}
              </Lozenge>
            )}
          </Inline>

          <Inline space="space.050" shouldWrap>
            <Button
              appearance="subtle"
              onClick={() => onToggleExpand(doc.pageId)}
            >
              {expanded ? 'Hide rules ▴' : 'Show rules ▾'}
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
                <Inline space="space.075" alignBlock="center">
                  <Lozenge appearance="inprogress">MUST</Lozenge>
                </Inline>
                {doc.mustRules.map((rule, idx) => renderRuleRow('MUST', rule, idx))}
              </Stack>
            )}

            {doc.mustNotRules.length > 0 && (
              <Stack space="space.050">
                <Inline space="space.075" alignBlock="center">
                  <Lozenge appearance="removed">MUST NOT</Lozenge>
                </Inline>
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
