import React, { useEffect, useRef, useState } from 'react';

export function ReportModal({ markdown, onClose }: { markdown: string; onClose: () => void }) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  };

  return (
    <div className="sg-scrim" onClick={onClose}>
      <div
        className="sg-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sg-report-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sg-modal-head">
          <h2 id="sg-report-title">Executive governance report</h2>
          <span className="sg-muted" style={{ fontSize: 12 }}>
            {copied === 'done' ? 'Copied as Markdown' : copied === 'failed' ? 'Select the text to copy it' : 'Markdown'}
          </span>
          <button type="button" className="sg-btn primary small" onClick={() => void copy()}>
            Copy
          </button>
          <button ref={closeRef} type="button" className="sg-btn small ghost" onClick={onClose} aria-label="Close report">
            ×
          </button>
        </div>
        <pre>{markdown}</pre>
      </div>
    </div>
  );
}
