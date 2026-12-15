import React, { useState } from 'react';
import {
  Box,
  Button,
  Checkbox,
  Inline,
  Lozenge,
  Select,
  Stack,
  Strong,
  Text,
  Textfield,
  xcss,
} from '@forge/react';
import type { CustomTicketRule } from '../../../shared/types';

interface CustomRulesSectionProps {
  customRules: CustomTicketRule[];
  showForm: boolean;
  busy: boolean;
  onAdd: (ruleType: 'MUST' | 'MUST_NOT', text: string) => Promise<void>;
  onToggle: (ruleId: string, enabled: boolean) => void;
  onDelete: (ruleId: string) => void;
}

const sectionStyle = xcss({
  padding: 'space.150',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  borderRadius: 'border.radius',
});

const RULE_TYPE_OPTIONS = [
  { label: 'MUST', value: 'MUST' },
  { label: 'MUST NOT', value: 'MUST_NOT' },
];

export const CustomRulesSection: React.FC<CustomRulesSectionProps> = ({
  customRules,
  showForm,
  busy,
  onAdd,
  onToggle,
  onDelete,
}) => {
  const [ruleType, setRuleType] = useState<'MUST' | 'MUST_NOT'>('MUST');
  const [text, setText] = useState('');

  if (!showForm && customRules.length === 0) {
    return null;
  }

  const handleAdd = async (): Promise<void> => {
    const trimmed = text.trim();
    if (!trimmed) return;
    await onAdd(ruleType, trimmed);
    setText('');
  };

  return (
    <Box xcss={sectionStyle}>
      <Stack space="space.100">
        <Text>
          <Strong>Ticket-Specific Custom Guardrails</Strong>
        </Text>

        {showForm && (
          <Inline space="space.075" alignBlock="center">
            <Select
              options={RULE_TYPE_OPTIONS}
              value={RULE_TYPE_OPTIONS.find((o) => o.value === ruleType)}
              onChange={(opt) =>
                setRuleType(opt?.value === 'MUST_NOT' ? 'MUST_NOT' : 'MUST')
              }
            />
            <Textfield
              name="custom-rule-text"
              placeholder="e.g. Never modify legacy billing_v1 table..."
              value={text}
              onChange={(e) => setText(String(e.target?.value ?? ''))}
            />
            <Button
              appearance="primary"
              isDisabled={busy || !text.trim()}
              onClick={handleAdd}
            >
              Add Rule
            </Button>
          </Inline>
        )}

        {customRules.map((rule) => (
          <Inline key={rule.id} spread="space-between" alignBlock="center">
            <Inline space="space.075" alignBlock="center">
              <Lozenge appearance={rule.ruleType === 'MUST' ? 'success' : 'removed'}>
                {rule.ruleType === 'MUST' ? 'MUST' : 'MUST NOT'}
              </Lozenge>
              <Checkbox
                label={rule.text}
                isChecked={rule.enabled}
                isDisabled={busy}
                onChange={(e) => onToggle(rule.id, Boolean(e.target?.checked))}
              />
            </Inline>
            <Button
              appearance="subtle"
              isDisabled={busy}
              onClick={() => onDelete(rule.id)}
            >
              Delete
            </Button>
          </Inline>
        ))}
      </Stack>
    </Box>
  );
};
