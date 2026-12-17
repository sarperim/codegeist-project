import React, { useState } from 'react';
import type { Toast } from '../hooks/useHub';
import { SparkIcon } from './ui';

export interface RovoContext {
  label: string;
  describe: string;
}

interface RovoComposerProps {
  available: boolean;
  context: RovoContext | null;
  projectLabel: string;
  suggestions: string[];
  onClearContext?: () => void;
  onAsk: (prompt: string) => Promise<void>;
  toast: Toast | null;
  onDismissToast: () => void;
}

export function RovoComposer({
  available,
  context,
  projectLabel,
  suggestions,
  onClearContext,
  onAsk,
  toast,
  onDismissToast,
}: RovoComposerProps) {
  const [draft, setDraft] = useState('');

  const send = async () => {
    const question = draft.trim();
    if (!question) return;
    const prompt = context ? `${question}\n\nContext: ${context.describe}` : `${question}\n\nProject: ${projectLabel}`;
    await onAsk(prompt);
    setDraft('');
  };

  return (
    <div className="sg-composer-dock">
      {toast && (
        <div className={`sg-toast${toast.kind === 'error' ? ' error' : ''}`} role={toast.kind === 'error' ? 'alert' : 'status'} key={toast.id}>
          <span>{toast.text}</span>
          <button type="button" className="sg-btn small ghost" onClick={onDismissToast} aria-label="Dismiss message">
            ×
          </button>
        </div>
      )}
      {available ? (
        <>
          {suggestions.length > 0 && (
            <div className="sg-prompts">
              {suggestions.map((s) => (
                <button key={s} type="button" className="sg-prompt" onClick={() => setDraft(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
          <form
            className="sg-composer"
            aria-label="Ask Rovo"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <SparkIcon />
            {context && (
              <span className="sg-ctx">
                {context.label}
                {onClearContext && (
                  <button type="button" onClick={onClearContext} aria-label={`Remove ${context.label} from the question`}>
                    ×
                  </button>
                )}
              </span>
            )}
            <label style={{ flex: 1, minWidth: 0, display: 'flex' }}>
              <span className="sg-sr">Question for Rovo</span>
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={context ? `Ask Rovo about ${context.label}…` : `Ask Rovo about specs, rules and tickets in ${projectLabel}…`}
              />
            </label>
            <span className="sg-agent">SpecGuard Architect</span>
            <button type="submit" className="sg-send" aria-label="Send to Rovo" aria-disabled={!draft.trim()}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--sg-on-brand)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </button>
          </form>
        </>
      ) : (
        <div className="sg-toast" role="note">
          <span className="sg-muted">Rovo isn't turned on for this site, so questions to SpecGuard Architect are unavailable.</span>
        </div>
      )}
    </div>
  );
}
