import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  useProductContext,
  xcss,
} from '@forge/react';
import { formatDocTypeLabel } from '../../shared/constants';
import type { ConfluenceMacroResponse } from '../../shared/types';
import { invokeRpc } from '../utils/invokeRpc';

const cardStyle = xcss({
  padding: 'space.150',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  borderRadius: 'border.radius',
});

function getTicketStatusAppearance(
  status: 'CONFLICT' | 'SHIPPED_DRIFT' | 'DRIFT' | 'COMPLIANT'
): 'removed' | 'moved' | 'success' {
  switch (status) {
    case 'CONFLICT':
    case 'SHIPPED_DRIFT':
      return 'removed';
    case 'DRIFT':
      return 'moved';
    default:
      return 'success';
  }
}

function getTicketStatusLabel(
  status: 'CONFLICT' | 'SHIPPED_DRIFT' | 'DRIFT' | 'COMPLIANT'
): string {
  return status === 'SHIPPED_DRIFT' ? 'SHIPPED DRIFT' : status;
}

function getComplianceAppearance(
  status: 'PASSED' | 'FAILED' | 'PARTIAL' | 'PENDING'
): 'success' | 'removed' | 'moved' | 'default' {
  switch (status) {
    case 'PASSED':
      return 'success';
    case 'FAILED':
      return 'removed';
    case 'PARTIAL':
      return 'moved';
    default:
      return 'default';
  }
}

const ConfluenceMacroApp: React.FC = () => {
  const context = useProductContext();
  const pageId = String(
    (context?.extension?.content as { id?: string } | undefined)?.id ?? ''
  );
  const siteUrl = (context as { siteUrl?: string } | undefined)?.siteUrl;

  const [data, setData] = useState<ConfluenceMacroResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async (): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        const res = await invokeRpc<ConfluenceMacroResponse>('getMacroStatus', {
          pageId,
        });
        if (active) setData(res);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to load SpecGuard status.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [pageId]);

  if (loading) {
    return (
      <Box xcss={cardStyle}>
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Loading SpecGuard Jira governance status...</Text>
        </Inline>
      </Box>
    );
  }

  if (error) {
    return (
      <SectionMessage appearance="error" title="SpecGuard Macro Error">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  const tickets = data?.governedTickets ?? [];
  const spec = data?.spec;

  return (
    <Box xcss={cardStyle}>
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.075" alignBlock="center">
            <Text>
              <Strong>SpecGuard Live Governance Status</Strong>
            </Text>
            {spec && (
              <Lozenge appearance="inprogress">
                {formatDocTypeLabel(spec.docType)}
              </Lozenge>
            )}
            {spec && spec.lifecycleStatus !== 'ACTIVE' && (
              <Lozenge appearance="removed">{spec.lifecycleStatus}</Lozenge>
            )}
            {spec?.hasDrift && (
              <Lozenge appearance="moved">
                {`Spec Drift: v${spec.pageVersion} → v${spec.latestPageVersion}`}
              </Lozenge>
            )}
          </Inline>
          <Inline space="space.075" alignBlock="center">
            <Lozenge appearance="new">
              {`${tickets.length} Jira Ticket${tickets.length === 1 ? '' : 's'}`}
            </Lozenge>
            {spec && (
              <Lozenge appearance="default">
                {`Blast Radius: ${spec.blastRadiusScore}`}
              </Lozenge>
            )}
          </Inline>
        </Inline>

        {tickets.length === 0 ? (
          <Text>
            No Jira tickets are currently linked to this Confluence page yet. Once a
            Jira ticket matches this page&apos;s labels or is manually pinned, it will
            appear here with live compliance status.
          </Text>
        ) : (
          <Stack space="space.050">
            {tickets.map((t) => (
              <Inline
                key={t.issueKey}
                spread="space-between"
                alignBlock="center"
              >
                <Inline space="space.075" alignBlock="center">
                  {siteUrl ? (
                    <Link href={`${siteUrl}/browse/${t.issueKey}`} openNewTab>
                      {t.issueKey}
                    </Link>
                  ) : (
                    <Text>
                      <Strong>{t.issueKey}</Strong>
                    </Text>
                  )}
                  <Lozenge appearance="default">{t.projectKey}</Lozenge>
                  {t.issueStatusName && (
                    <Lozenge
                      appearance={
                        t.issueStatusCategory === 'done' ? 'success' : 'default'
                      }
                    >
                      {t.issueStatusName}
                    </Lozenge>
                  )}
                </Inline>
                <Inline space="space.050" alignBlock="center">
                  {((t.addedRuleCount ?? 0) > 0 || (t.removedRuleCount ?? 0) > 0) && (
                    <Lozenge appearance="moved">
                      {`+${t.addedRuleCount ?? 0} / -${t.removedRuleCount ?? 0} rules`}
                    </Lozenge>
                  )}
                  <Lozenge appearance={getTicketStatusAppearance(t.status)} isBold>
                    {getTicketStatusLabel(t.status)}
                  </Lozenge>
                  <Lozenge appearance={getComplianceAppearance(t.complianceStatus)}>
                    {`Agent: ${t.complianceStatus}`}
                  </Lozenge>
                </Inline>
              </Inline>
            ))}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ConfluenceMacroApp />
  </React.StrictMode>
);
