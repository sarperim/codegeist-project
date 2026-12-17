import React from 'react';
import type { HealthSummary, QueueItem } from '../lib/health';
import type { HubActions } from '../hooks/useHub';
import { QueueActionButton } from './Inspector';
import { Mark, Tag } from './ui';

interface QueueViewProps {
  queue: QueueItem[];
  summary: HealthSummary;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onShowOnMap: (issueKey: string) => void;
  onShowTickets: () => void;
  actions: HubActions;
  busyKey: string | null;
  rovoAvailable: boolean;
}

export function QueueView(props: QueueViewProps) {
  const { queue, summary, onSelect, onShowTickets } = props;
  const selected = queue.find((q) => q.id === props.selectedId) ?? queue[0];

  if (queue.length === 0) {
    return (
      <div className="sg-empty">
        <Mark level="ok" />
        <h2>Nothing needs a decision</h2>
        <p>Every tracked ticket meets its rules, and no waiver has run out.</p>
        <button type="button" className="sg-btn" onClick={onShowTickets}>
          See all tickets
        </button>
      </div>
    );
  }

  const groups = [
    { level: 'block' as const, title: `Blocking · ${summary.blocking}`, hint: 'Fails the compliance gate on the next transition' },
    { level: 'warn' as const, title: `To review · ${summary.review}`, hint: 'Not blocking yet' },
  ];

  return (
    <div className="sg-split">
      <section aria-label="Items that need a decision">
        <div className="sg-page-head">
          <h1 className="sg-page-title sg-num">
            {queue.length} {queue.length === 1 ? 'needs' : 'need'} a decision
          </h1>
          <span className="sg-muted" style={{ fontSize: 12 }}>Sorted by what blocks work first</span>
        </div>
        {groups.map((g) => {
          const items = queue.filter((q) => q.level === g.level);
          if (items.length === 0) return null;
          return (
            <div key={g.level}>
              <div className="sg-group-head">
                <h2 className={`sg-section-title ${g.level}`} style={{ margin: 0 }}>{g.title}</h2>
                <span className="sg-muted" style={{ fontSize: 11 }}>{g.hint}</span>
              </div>
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="sg-row"
                  aria-pressed={item.id === selected?.id}
                  onClick={() => onSelect(item.id)}
                >
                  <Mark level={item.level} />
                  <span className="sg-row-body">
                    <span className="sg-row-meta">
                      <span className="sg-mono sg-subtle">{item.issueKey}</span>
                      <Tag level={item.level}>{item.tag}</Tag>
                      <span className="sg-muted">{item.context}</span>
                    </span>
                    <span className="sg-row-title">{item.title}</span>
                  </span>
                  {item.status && <span className="sg-muted" style={{ fontSize: 12 }}>{item.status}</span>}
                </button>
              ))}
            </div>
          );
        })}
        <div className="sg-allclear">
          <Mark level="ok" />
          <span>
            {summary.healthyTickets} other tickets meet every rule.{' '}
            <button type="button" className="sg-link" onClick={onShowTickets}>
              See all tickets
            </button>
          </span>
        </div>
      </section>

      {selected && <QueueDetail {...props} item={selected} />}
    </div>
  );
}

function QueueDetail({ item, actions, busyKey, rovoAvailable, onShowOnMap }: QueueViewProps & { item: QueueItem }) {
  return (
    <aside className="sg-detail" aria-label="Item detail" key={item.id}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div className="sg-row-meta">
          <span className="sg-mono sg-subtle">{item.issueKey}</span>
          <Tag level={item.level}>{item.tag}</Tag>
          {item.status && <span className="sg-muted">{item.status}</span>}
        </div>
        <h2 className="sg-detail-title">{item.title}</h2>
      </div>
      <div className={`sg-why ${item.level}`} style={{ fontSize: 13.5 }}>{item.why}</div>
      {item.lines.length > 0 && (
        <div>
          <h3 className="sg-section-title">{item.linesTitle}</h3>
          {item.lines.map((l, i) => (
            <div key={i} className={`sg-list-row ${l.tone}`}>
              <span>{l.mark}</span>
              <span className="sg-mono">{l.text}</span>
            </div>
          ))}
          {item.source && (
            <div className="sg-muted" style={{ fontSize: 12, paddingTop: 6, borderTop: '1px solid var(--sg-hairline)' }}>
              {item.source}
            </div>
          )}
        </div>
      )}
      {item.files.length > 0 && (
        <div>
          <h3 className="sg-section-title">Code the coding agent reported</h3>
          {item.files.map((f) => (
            <div key={f} className="sg-mono sg-subtle" style={{ fontSize: 12 }}>{f}</div>
          ))}
        </div>
      )}
      {item.followUpIssueKey && (
        <div className="sg-muted" style={{ fontSize: 12 }}>
          Follow-up ticket{' '}
          <button type="button" className="sg-link" onClick={() => actions.openTicket(item.followUpIssueKey!)}>
            {item.followUpIssueKey}
          </button>
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <QueueActionButton item={item} actions={actions} busyKey={busyKey} rovoAvailable={rovoAvailable} primary />
        {item.kind !== 'UNCOVERED_RISK' && (
          <button type="button" className="sg-btn" onClick={() => onShowOnMap(item.issueKey)}>
            Show on map
          </button>
        )}
        <button type="button" className="sg-btn" onClick={() => actions.openTicket(item.issueKey)}>
          Open in Jira
        </button>
      </div>
    </aside>
  );
}
