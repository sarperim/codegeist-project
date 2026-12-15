import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  EmptyState,
  FilePicker,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Tag,
  TagGroup,
  Text,
  TextArea,
  Textfield,
  xcss
} from '@forge/react';
import { invoke } from '@forge/bridge';

const pageStyle = xcss({
  padding: 'space.300',
  maxWidth: '1000px'
});

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.200',
  padding: 'space.250'
});

const statCardStyle = xcss({
  backgroundColor: 'color.background.neutral',
  borderRadius: 'border.radius.200',
  padding: 'space.200',
  minWidth: '160px'
});

const formBoxStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.200',
  padding: 'space.250'
});

const CATEGORY_OPTIONS = [
  { label: 'Architecture', value: 'Architecture' },
  { label: 'Business Rule', value: 'Business Rule' },
  { label: 'Security', value: 'Security' },
  { label: 'API Contract', value: 'API Contract' }
];

const IMPORT_CATEGORY_OPTIONS = [
  { label: 'Auto-detect from Markdown (Recommended)', value: 'AUTO' },
  ...CATEGORY_OPTIONS
];

const FILTER_OPTIONS = [
  { label: 'All Categories', value: 'ALL' },
  ...CATEGORY_OPTIONS
];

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
  const [decisions, setDecisions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showAddPanel, setShowAddPanel] = useState(false);
  const [filterCat, setFilterCat] = useState('ALL');
  const [banner, setBanner] = useState(null);

  // Markdown import state
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [pastedMarkdown, setPastedMarkdown] = useState('');
  const [importCategory, setImportCategory] = useState('AUTO');

  // Manual form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Architecture');
  const [summary, setSummary] = useState('');
  const [tags, setTags] = useState('');
  const [dos, setDos] = useState('');
  const [donts, setDonts] = useState('');
  const [forbiddenTerms, setForbiddenTerms] = useState('');

  const loadDecisions = async () => {
    setLoading(true);
    try {
      const res = await invoke('getDecisions');
      setDecisions(res?.decisions || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDecisions();
  }, []);

  const handleSeedSamples = async () => {
    setSaving(true);
    try {
      const res = await invoke('seedSamples');
      setDecisions(res?.decisions || []);
      setBanner({
        appearance: 'confirmation',
        title: 'Sample Architecture & Business Decisions loaded!',
        body: 'Open any Jira ticket and click "DecisionGuard Context" to see automatic matching, conflict alerts, and the live MCP Context Pack.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleImportMarkdown = async () => {
    if (uploadedFiles.length === 0 && !pastedMarkdown.trim()) {
      setBanner({
        appearance: 'warning',
        title: 'No Markdown provided',
        body: 'Upload one or more .md files or paste Markdown content below.'
      });
      return;
    }
    setSaving(true);
    try {
      const res = await invoke('importMarkdown', {
        files: uploadedFiles,
        markdown: pastedMarkdown,
        defaultCategory: importCategory
      });
      const count = res?.imported?.length || 0;
      setDecisions(res?.decisions || []);
      setUploadedFiles([]);
      setPastedMarkdown('');
      setShowAddPanel(false);
      setBanner({
        appearance: count > 0 ? 'confirmation' : 'warning',
        title:
          count > 0
            ? `Imported ${count} decision${count > 1 ? 's' : ''} from Markdown!`
            : 'Could not extract any decisions',
        body:
          count > 0
            ? `Extracted IDs: ${res.imported.map((d) => d.id).join(', ')}. Tags, Do's/Don'ts, and conflict triggers were parsed automatically.`
            : 'Make sure your Markdown has at least one heading (# or ##) and text.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async () => {
    if (!title.trim() || !summary.trim()) {
      setBanner({
        appearance: 'warning',
        title: 'Title and Summary are required',
        body: 'Please fill in at least the decision title and summary.'
      });
      return;
    }
    setSaving(true);
    try {
      const res = await invoke('createDecision', {
        title,
        category,
        summary,
        tags,
        dos,
        donts,
        forbiddenTerms,
        status: 'Active'
      });
      setDecisions(res?.decisions || []);
      setTitle('');
      setSummary('');
      setTags('');
      setDos('');
      setDonts('');
      setForbiddenTerms('');
      setShowAddPanel(false);
      setBanner({
        appearance: 'confirmation',
        title: `Decision ${res?.created?.id || ''} saved`,
        body: 'It is now active for Jira ticket matching, conflict detection, and MCP agent context packs.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (id) => {
    setSaving(true);
    try {
      const res = await invoke('toggleStatus', { id });
      setDecisions(res?.decisions || []);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    setSaving(true);
    try {
      const res = await invoke('deleteDecision', { id });
      setDecisions(res?.decisions || []);
    } finally {
      setSaving(false);
    }
  };

  const activeCount = decisions.filter((d) => d.status === 'Active').length;
  const supersededCount = decisions.filter((d) => d.status !== 'Active').length;
  const filtered =
    filterCat === 'ALL'
      ? decisions
      : decisions.filter((d) => d.category === filterCat);

  return (
    <Box xcss={pageStyle}>
      <Stack space="space.300">
        <Inline spread="space-between" alignBlock="center">
          <Stack space="space.050">
            <Heading as="h1">DecisionGuard Hub</Heading>
            <Text>
              Import Architecture Decisions (ADRs) & Business Analysis Markdown files into
              Jira — automatically linked to tickets and served to AI coding agents via MCP.
            </Text>
          </Stack>
          <ButtonGroup>
            <Button
              appearance="subtle"
              isDisabled={saving}
              onClick={handleSeedSamples}
            >
              Load Sample Pack
            </Button>
            <Button
              appearance="primary"
              onClick={() => setShowAddPanel((v) => !v)}
            >
              {showAddPanel ? 'Close' : '+ Import .md / Add'}
            </Button>
          </ButtonGroup>
        </Inline>

        {banner && (
          <SectionMessage appearance={banner.appearance} title={banner.title}>
            <Text>{banner.body}</Text>
          </SectionMessage>
        )}

        <Inline space="space.200">
          <Box xcss={statCardStyle}>
            <Stack space="space.050">
              <Text>Total Decisions</Text>
              <Heading as="h2">{decisions.length}</Heading>
            </Stack>
          </Box>
          <Box xcss={statCardStyle}>
            <Stack space="space.050">
              <Text>Active Guardrails</Text>
              <Heading as="h2">{activeCount}</Heading>
            </Stack>
          </Box>
          <Box xcss={statCardStyle}>
            <Stack space="space.050">
              <Text>Superseded (Excluded from MCP)</Text>
              <Heading as="h2">{supersededCount}</Heading>
            </Stack>
          </Box>
        </Inline>

        {showAddPanel && (
          <Box xcss={formBoxStyle}>
            <Tabs id="add-decision-tabs">
              <TabList>
                <Tab>Import Markdown (.md)</Tab>
                <Tab>Manual Form</Tab>
              </TabList>

              <TabPanel>
                <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
                  <Stack space="space.200">
                    <SectionMessage
                      appearance="information"
                      title="Drop your ARCHITECTURE.md, ADR, or Business Analysis .md file"
                    >
                      <Text>
                        Each "## Heading" section is automatically split into a structured
                        Decision Record with auto-detected category, tags, Do's/Don'ts, and
                        conflict triggers (terms in backticks on Never/Don't lines).
                      </Text>
                    </SectionMessage>

                    <FilePicker
                      label="Upload .md file(s)"
                      description="Select one or more Markdown (.md) files from your computer"
                      onChange={(files) => setUploadedFiles(files || [])}
                    />

                    {uploadedFiles.length > 0 && (
                      <TagGroup>
                        {uploadedFiles.map((f) => (
                          <Tag key={f.name} text={`Ready: ${f.name}`} color="green" />
                        ))}
                      </TagGroup>
                    )}

                    <Stack space="space.050">
                      <Label labelFor="md-paste">Or Paste Markdown Directly</Label>
                      <TextArea
                        id="md-paste"
                        placeholder={
                          '## SEC-010: Encrypt PII at Rest\nAll customer PII must be encrypted using AES-256.\n- Do: Use KMS-managed keys\n- Never store `plaintext SSN` or `unencrypted email` in logs'
                        }
                        value={pastedMarkdown}
                        onChange={(e) => setPastedMarkdown(e.target.value)}
                      />
                    </Stack>

                    <Stack space="space.050">
                      <Label labelFor="md-cat">Category Mode</Label>
                      <Select
                        inputId="md-cat"
                        options={IMPORT_CATEGORY_OPTIONS}
                        defaultValue={IMPORT_CATEGORY_OPTIONS[0]}
                        onChange={(opt) => setImportCategory(opt.value)}
                      />
                    </Stack>

                    <Inline space="space.100">
                      <Button
                        appearance="primary"
                        isDisabled={saving}
                        onClick={handleImportMarkdown}
                      >
                        Parse & Import Decisions
                      </Button>
                      <Button
                        appearance="subtle"
                        onClick={() => setShowAddPanel(false)}
                      >
                        Cancel
                      </Button>
                    </Inline>
                  </Stack>
                </Box>
              </TabPanel>

              <TabPanel>
                <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
                  <Stack space="space.200">
                    <Stack space="space.050">
                      <Label labelFor="dec-title">Title *</Label>
                      <Textfield
                        id="dec-title"
                        placeholder="e.g. Use HttpOnly Cookies for Auth Tokens"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                      />
                    </Stack>

                    <Stack space="space.050">
                      <Label labelFor="dec-cat">Category</Label>
                      <Select
                        inputId="dec-cat"
                        options={CATEGORY_OPTIONS}
                        defaultValue={CATEGORY_OPTIONS[0]}
                        onChange={(opt) => setCategory(opt.value)}
                      />
                    </Stack>

                    <Stack space="space.050">
                      <Label labelFor="dec-summary">Decision Summary *</Label>
                      <TextArea
                        id="dec-summary"
                        placeholder="Describe the architectural decision or business rule clearly..."
                        value={summary}
                        onChange={(e) => setSummary(e.target.value)}
                      />
                    </Stack>

                    <Stack space="space.050">
                      <Label labelFor="dec-tags">Matching Keywords / Tags (comma-separated)</Label>
                      <Textfield
                        id="dec-tags"
                        placeholder="e.g. auth, login, session, token, security"
                        value={tags}
                        onChange={(e) => setTags(e.target.value)}
                      />
                    </Stack>

                    <Stack space="space.050">
                      <Label labelFor="dec-dos">Do's / Requirements (one per line)</Label>
                      <TextArea
                        id="dec-dos"
                        placeholder="Use HttpOnly + SameSite=Strict cookies"
                        value={dos}
                        onChange={(e) => setDos(e.target.value)}
                      />
                    </Stack>

                    <Stack space="space.050">
                      <Label labelFor="dec-donts">Don'ts / Guardrails (one per line)</Label>
                      <TextArea
                        id="dec-donts"
                        placeholder="Never store JWT tokens in localStorage"
                        value={donts}
                        onChange={(e) => setDonts(e.target.value)}
                      />
                    </Stack>

                    <Stack space="space.050">
                      <Label labelFor="dec-forbidden">
                        Conflict Trigger Terms (comma-separated)
                      </Label>
                      <Textfield
                        id="dec-forbidden"
                        placeholder="e.g. localstorage, sessionstorage"
                        value={forbiddenTerms}
                        onChange={(e) => setForbiddenTerms(e.target.value)}
                      />
                    </Stack>

                    <Inline space="space.100">
                      <Button
                        appearance="primary"
                        isDisabled={saving}
                        onClick={handleCreate}
                      >
                        Save Decision
                      </Button>
                      <Button
                        appearance="subtle"
                        onClick={() => setShowAddPanel(false)}
                      >
                        Cancel
                      </Button>
                    </Inline>
                  </Stack>
                </Box>
              </TabPanel>
            </Tabs>
          </Box>
        )}

        <Inline spread="space-between" alignBlock="center">
          <Heading as="h2">Decision Library ({filtered.length})</Heading>
          <Box xcss={xcss({ width: '220px' })}>
            <Select
              options={FILTER_OPTIONS}
              defaultValue={FILTER_OPTIONS[0]}
              onChange={(opt) => setFilterCat(opt.value)}
            />
          </Box>
        </Inline>

        {loading ? (
          <Inline alignInline="center">
            <Spinner size="large" />
          </Inline>
        ) : filtered.length === 0 ? (
          <EmptyState
            header="No decisions recorded yet"
            description="Upload an ARCHITECTURE.md / Business Analysis .md file, or load our sample pack to test ticket matching and conflict alerts immediately."
            primaryAction={
              <Button
                appearance="primary"
                onClick={() => setShowAddPanel(true)}
              >
                Import .md File
              </Button>
            }
            secondaryAction={
              <Button appearance="subtle" onClick={handleSeedSamples}>
                Load Sample Pack
              </Button>
            }
          />
        ) : (
          <Stack space="space.200">
            {filtered.map((dec) => (
              <Box key={dec.id} xcss={cardStyle}>
                <Stack space="space.150">
                  <Inline spread="space-between" alignBlock="center">
                    <Inline space="space.100" alignBlock="center">
                      <Lozenge appearance="default" isBold>
                        {dec.id}
                      </Lozenge>
                      <Lozenge appearance={categoryAppearance(dec.category)}>
                        {dec.category}
                      </Lozenge>
                      <Lozenge
                        appearance={dec.status === 'Active' ? 'success' : 'moved'}
                        isBold
                      >
                        {dec.status}
                      </Lozenge>
                    </Inline>
                    <ButtonGroup>
                      <Button
                        appearance="subtle"
                        isDisabled={saving}
                        onClick={() => handleToggleStatus(dec.id)}
                      >
                        {dec.status === 'Active'
                          ? 'Mark Superseded'
                          : 'Reactivate'}
                      </Button>
                      <Button
                        appearance="subtle"
                        isDisabled={saving}
                        onClick={() => handleDelete(dec.id)}
                      >
                        Delete
                      </Button>
                    </ButtonGroup>
                  </Inline>

                  <Heading as="h3">{dec.title}</Heading>
                  <Text>{dec.summary}</Text>

                  {dec.dos && dec.dos.length > 0 && (
                    <Stack space="space.050">
                      <Text>
                        <Lozenge appearance="success">DO</Lozenge> {dec.dos.join(' • ')}
                      </Text>
                    </Stack>
                  )}

                  {dec.donts && dec.donts.length > 0 && (
                    <Stack space="space.050">
                      <Text>
                        <Lozenge appearance="removed">DON'T</Lozenge>{' '}
                        {dec.donts.join(' • ')}
                      </Text>
                    </Stack>
                  )}

                  {dec.tags && dec.tags.length > 0 && (
                    <TagGroup>
                      {dec.tags.map((t) => (
                        <Tag key={t} text={t} />
                      ))}
                    </TagGroup>
                  )}
                </Stack>
              </Box>
            ))}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
