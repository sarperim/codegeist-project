import React from 'react';
import {
  Button,
  CodeBlock,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  Stack,
  Strong,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
} from '@forge/react';
import { ATLASSIAN_MCP_URL, SPECGUARD_MCP_URL } from '../../../shared/constants';

interface McpSetupModalProps {
  isOpen: boolean;
  issueKey?: string;
  agentContextPreview?: string;
  onClose: () => void;
}

export const McpSetupModal: React.FC<McpSetupModalProps> = ({
  isOpen,
  issueKey,
  agentContextPreview,
  onClose,
}) => {
  const targetIssue = issueKey ?? 'PROJ-1';

  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        atlassian: {
          url: ATLASSIAN_MCP_URL,
        },
        specguard: {
          url: SPECGUARD_MCP_URL,
        },
      },
    },
    null,
    2
  );

  const claudeConfig = `# 1. Add Atlassian Remote MCP + SpecGuard Forge MCP
claude mcp add --transport http atlassian ${ATLASSIAN_MCP_URL}
claude mcp add --transport http specguard ${SPECGUARD_MCP_URL}

# Or paste into project .mcp.json:
${JSON.stringify(
  {
    mcpServers: {
      atlassian: { type: 'http', url: ATLASSIAN_MCP_URL },
      specguard: { type: 'http', url: SPECGUARD_MCP_URL },
    },
  },
  null,
  2
)}`;

  const geminiConfig = JSON.stringify(
    {
      mcpServers: {
        atlassian: {
          command: 'npx',
          args: ['-y', 'mcp-remote', ATLASSIAN_MCP_URL],
        },
        specguard: {
          command: 'npx',
          args: ['-y', 'mcp-remote', SPECGUARD_MCP_URL, '--protocol', 'auto'],
        },
      },
    },
    null,
    2
  );

  const samplePrompt = `Implement ${targetIssue}. First fetch ${targetIssue} via Atlassian MCP (or SpecGuard get-issue-guardrails), read every linked Confluence ADR/BA page, obey all MUST/MUST NOT rules, and call submit-compliance-report with file paths before finishing.`;

  return (
    <ModalTransition>
      {isOpen && (
        <Modal onClose={onClose} width="large">
          <ModalHeader>
            <ModalTitle>Connect Coding Agent via MCP</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <Stack space="space.150">
              <Text>
                Copy the config below into Cursor, Claude Code, or Gemini CLI. External
                coding agents will automatically pull <Strong>{targetIssue}</Strong>{' '}
                guardrails, read linked Confluence specs, and submit verification
                evidence back to Jira.
              </Text>

              <Tabs id="specguard-mcp-tabs">
                <TabList>
                  <Tab>Cursor</Tab>
                  <Tab>Claude Code</Tab>
                  <Tab>Gemini / Antigravity</Tab>
                  <Tab>Payload Preview</Tab>
                </TabList>
                <TabPanel>
                  <Stack space="space.075">
                    <Text>
                      Save to <Strong>.cursor/mcp.json</Strong> in your repository:
                    </Text>
                    <CodeBlock language="json" text={cursorConfig} />
                  </Stack>
                </TabPanel>
                <TabPanel>
                  <Stack space="space.075">
                    <Text>
                      Run in your terminal or save to <Strong>.mcp.json</Strong>:
                    </Text>
                    <CodeBlock language="bash" text={claudeConfig} />
                  </Stack>
                </TabPanel>
                <TabPanel>
                  <Stack space="space.075">
                    <Text>
                      Save to <Strong>~/.gemini/config/mcp_config.json</Strong>:
                    </Text>
                    <CodeBlock language="json" text={geminiConfig} />
                  </Stack>
                </TabPanel>
                <TabPanel>
                  <Stack space="space.075">
                    <Text>
                      Exact <Strong>Agent Context</Strong> Markdown synced to{' '}
                      <Strong>{targetIssue}</Strong>:
                    </Text>
                    <CodeBlock
                      language="markdown"
                      text={agentContextPreview || 'No Agent Context synced yet.'}
                    />
                  </Stack>
                </TabPanel>
              </Tabs>

              <Stack space="space.050">
                <Text>
                  <Strong>Ready-to-Use Agent Prompt:</Strong>
                </Text>
                <CodeBlock language="text" text={samplePrompt} />
              </Stack>
            </Stack>
          </ModalBody>
          <ModalFooter>
            <Button appearance="primary" onClick={onClose}>
              Done
            </Button>
          </ModalFooter>
        </Modal>
      )}
    </ModalTransition>
  );
};
