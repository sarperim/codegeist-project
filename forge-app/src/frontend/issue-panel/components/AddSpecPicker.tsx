import React, { useState } from 'react';
import { invokeRpc } from '../../utils/invokeRpc';
import {
  Box,
  Button,
  Inline,
  Lozenge,
  Spinner,
  Stack,
  Text,
  Textfield,
  xcss,
} from '@forge/react';
import type { SearchDocsResponse } from '../../../shared/types';

interface AddSpecPickerProps {
  projectKey: string;
  linkedPageIds: string[];
  busy: boolean;
  onPin: (pageId: string) => void;
}

const pickerBoxStyle = xcss({
  padding: 'space.150',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  borderRadius: 'border.radius',
});

export const AddSpecPicker: React.FC<AddSpecPickerProps> = ({
  projectKey,
  linkedPageIds,
  busy,
  onPin,
}) => {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchDocsResponse['candidates']>([]);
  const [hasSearched, setHasSearched] = useState(false);

  const handleSearch = async (): Promise<void> => {
    setSearching(true);
    try {
      const res = await invokeRpc<SearchDocsResponse>('searchDocs', {
        projectKey,
        query,
      });
      setResults(res.candidates ?? []);
      setHasSearched(true);
    } finally {
      setSearching(false);
    }
  };

  const linkedSet = new Set(linkedPageIds);

  return (
    <Box xcss={pickerBoxStyle}>
      <Stack space="space.100">
        <Text>Search Confluence ADRs & BA Specs</Text>
        <Inline space="space.100" alignBlock="center">
          <Textfield
            name="spec-search"
            placeholder="Search by keyword (e.g. webhook, drizzle)..."
            value={query}
            onChange={(e) => setQuery(String(e.target?.value ?? ''))}
          />
          <Button
            appearance="primary"
            isDisabled={searching || busy}
            onClick={handleSearch}
          >
            Search
          </Button>
        </Inline>

        {searching && <Spinner size="small" />}

        {!searching && hasSearched && results.length === 0 && (
          <Text>No matching labeled Confluence pages found.</Text>
        )}

        {results.map((cand) => {
          const alreadyLinked = linkedSet.has(cand.pageId);
          return (
            <Inline
              key={cand.pageId}
              spread="space-between"
              alignBlock="center"
            >
              <Inline space="space.100" alignBlock="center">
                <Lozenge appearance="inprogress">{cand.docType}</Lozenge>
                <Text>{cand.title}</Text>
              </Inline>
              <Button
                appearance="subtle"
                isDisabled={alreadyLinked || busy}
                onClick={() => onPin(cand.pageId)}
              >
                {alreadyLinked ? 'Linked' : 'Attach & Pin'}
              </Button>
            </Inline>
          );
        })}
      </Stack>
    </Box>
  );
};
