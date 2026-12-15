import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  CodeBlock,
  EmptyState,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Tag,
  TagGroup,
  Text,
  xcss
} from '@forge/react';
import { invoke } from '@forge/bridge';

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.200',
  padding: 'space.200'
});

const categoryAppearance = (cat) => {
  switch (cat) {
    case 'Security':
      return 'removed';
    case 'Architecture':
      return 'inprogress';
    case 'Business Rule':
      return 'new';
    case 'API Contract':
      return 'moved';
    default:
      return 'default';
  }
};

const App = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await invoke('getIssueContext');
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleLink = async (decisionId) => {
    setBusy(true);
    try {
      const res = await invoke('linkDecision', { decisionId });
      setData(res);
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async (decisionId) => {
    setBusy(true);
    try {
      const res = await invoke('unlinkDecision', { decisionId });
      setData(res);
    } finally {
      setBusy(false);
    }
  };

  const handleAutoLinkAll = async () => {
    const ids = (data?.suggestedDecisions || []).map((s) => s.decision.id);
    if (ids.length === 0) return;
    setBusy(true);
    try {
      const res = await invoke('autoLinkSuggested', { decisionIds: ids });
      setData(res);
    } finally {
      setBusy(false);
    }
  };

  const handleSeedSamples = async () => {
    setBusy(true);
    try {
      const res = await invoke('seedSamples');
      setData(res);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Inline alignInline="center">
        <Spinner size="medium" />
      </Inline>
    );
  }

  if (!data || data.error) {
    return (
      <SectionMessage appearance="error" title="Could not load ticket context">
        <Text>{data?.error || 'Unknown error'}</Text>
      </SectionMessage>
    );
  }

  const {
    linkedDecisions = [],
    suggestedDecisions = [],
    conflicts = [],
    mcpContextPack,
    allDecisions = []
  } = data;

  const linkedIds = new Set(linkedDecisions.map((d) => d.id));
  const unlinkedActive = allDecisions.filter(
    (d) => d.status === 'Active' && !linkedIds.has(d.id)
  );

  return (
    <Stack space="space.200">
      {conflicts.length > 0 && (
        <SectionMessage
          appearance="error"
          title={`Decision Conflict Detected (${conflicts.length})`}
        >
          <Stack space="space.100">
            {conflicts.map((c) => (
              <Stack key={c.decisionId} space="space.050">
                <Text>{c.reason}</Text>
                <Text>
                  <Lozenge appearance="success">REQUIRED</Lozenge> {c.requiredFix}
                </Text>
              </Stack>
            ))}
          </Stack>
        </SectionMessage>
      )}

      {allDecisions.length === 0 ? (
        <EmptyState
          header="DecisionGuard Hub is empty"
          description="Load the sample Architecture & Business Decisions pack (or add your own in DecisionGuard Hub) to see automatic ticket matching and MCP Context Packs."
          primaryAction={
            <Button
              appearance="primary"
              isDisabled={busy}
              onClick={handleSeedSamples}
            >
              Load Sample Decisions
            </Button>
          }
        />
      ) : (
        <Tabs id="decision-guard-tabs">
          <TabList>
            <Tab>
              Linked Decisions <Badge>{linkedDecisions.length}</Badge>
            </Tab>
            <Tab>
              Suggested <Badge appearance="primary">{suggestedDecisions.length}</Badge>
            </Tab>
            <Tab>MCP Context Pack</Tab>
            <Tab>All Active ({unlinkedActive.length})</Tab>
          </TabList>

          <TabPanel>
            <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
              {linkedDecisions.length === 0 ? (
                <SectionMessage
                  appearance="information"
                  title="No decisions linked to this ticket yet"
                >
                  <Text>
                    Check the "Suggested" or "All Active" tab to link relevant Architecture
                    Decisions and Business Rules so AI agents receive them via MCP.
                  </Text>
                </SectionMessage>
              ) : (
                <Stack space="space.150">
                  {linkedDecisions.map((dec) => (
                    <Box key={dec.id} xcss={cardStyle}>
                      <Stack space="space.100">
                        <Inline spread="space-between" alignBlock="center">
                          <Inline space="space.100">
                            <Lozenge isBold>{dec.id}</Lozenge>
                            <Lozenge appearance={categoryAppearance(dec.category)}>
                              {dec.category}
                            </Lozenge>
                            <Lozenge
                              appearance={
                                dec.status === 'Active' ? 'success' : 'moved'
                              }
                            >
                              {dec.status}
                            </Lozenge>
                          </Inline>
                          <Button
                            appearance="subtle"
                            isDisabled={busy}
                            onClick={() => handleUnlink(dec.id)}
                          >
                            Unlink
                          </Button>
                        </Inline>
                        <Heading as="h4">{dec.title}</Heading>
                        <Text>{dec.summary}</Text>
                        {dec.dos?.length > 0 && (
                          <Text>
                            <Lozenge appearance="success">DO</Lozenge>{' '}
                            {dec.dos.join(' • ')}
                          </Text>
                        )}
                        {dec.donts?.length > 0 && (
                          <Text>
                            <Lozenge appearance="removed">DON'T</Lozenge>{' '}
                            {dec.donts.join(' • ')}
                          </Text>
                        )}
                      </Stack>
                    </Box>
                  ))}
                </Stack>
              )}
            </Box>
          </TabPanel>

          <TabPanel>
            <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
              {suggestedDecisions.length === 0 ? (
                <SectionMessage
                  appearance="information"
                  title="No additional matches detected"
                >
                  <Text>
                    All automatically matched Active decisions are already linked, or no
                    keywords in this ticket matched your Decision Hub yet.
                  </Text>
                </SectionMessage>
              ) : (
                <Stack space="space.150">
                  <Inline spread="space-between" alignBlock="center">
                    <Text>
                      Matched automatically from this ticket's title, description, and
                      labels:
                    </Text>
                    <Button
                      appearance="primary"
                      isDisabled={busy}
                      onClick={handleAutoLinkAll}
                    >
                      Link All ({suggestedDecisions.length})
                    </Button>
                  </Inline>
                  {suggestedDecisions.map(({ decision, matchedKeywords }) => (
                    <Box key={decision.id} xcss={cardStyle}>
                      <Stack space="space.100">
                        <Inline spread="space-between" alignBlock="center">
                          <Inline space="space.100">
                            <Lozenge isBold>{decision.id}</Lozenge>
                            <Lozenge appearance={categoryAppearance(decision.category)}>
                              {decision.category}
                            </Lozenge>
                          </Inline>
                          <Button
                            appearance="primary"
                            isDisabled={busy}
                            onClick={() => handleLink(decision.id)}
                          >
                            + Link to Ticket
                          </Button>
                        </Inline>
                        <Heading as="h4">{decision.title}</Heading>
                        <Text>{decision.summary}</Text>
                        <TagGroup>
                          {matchedKeywords.map((kw) => (
                            <Tag key={kw} text={`matched: ${kw}`} color="blue" />
                          ))}
                        </TagGroup>
                      </Stack>
                    </Box>
                  ))}
                </Stack>
              )}
            </Box>
          </TabPanel>

          <TabPanel>
            <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
              <Stack space="space.150">
                <SectionMessage
                  appearance="discovery"
                  title="Agent-Ready MCP Context Pack"
                >
                  <Text>
                    This is the exact curated payload AI coding agents (Cursor, Claude Code,
                    Rovo) receive when pulling this ticket via DecisionGuard's MCP server —
                    only Active governing decisions and conflict alerts, zero doc bloat.
                  </Text>
                </SectionMessage>
                <CodeBlock
                  language="json"
                  text={JSON.stringify(mcpContextPack, null, 2)}
                />
              </Stack>
            </Box>
          </TabPanel>

          <TabPanel>
            <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
              {unlinkedActive.length === 0 ? (
                <Text>All Active decisions are already linked to this ticket.</Text>
              ) : (
                <Stack space="space.150">
                  {unlinkedActive.map((dec) => (
                    <Box key={dec.id} xcss={cardStyle}>
                      <Inline spread="space-between" alignBlock="center">
                        <Stack space="space.050">
                          <Inline space="space.100">
                            <Lozenge isBold>{dec.id}</Lozenge>
                            <Lozenge appearance={categoryAppearance(dec.category)}>
                              {dec.category}
                            </Lozenge>
                          </Inline>
                          <Heading as="h4">{dec.title}</Heading>
                        </Stack>
                        <Button
                          appearance="default"
                          isDisabled={busy}
                          onClick={() => handleLink(dec.id)}
                        >
                          + Link
                        </Button>
                      </Inline>
                    </Box>
                  ))}
                </Stack>
              )}
            </Box>
          </TabPanel>
        </Tabs>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
