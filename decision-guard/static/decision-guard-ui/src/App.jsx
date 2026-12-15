import React, { useEffect, useState } from 'react';
import { view } from '@forge/bridge';
import HubView from './HubView';
import IssuePanelView from './IssuePanelView';
import ConfluenceMacroView from './ConfluenceMacroView';

export default function App() {
  const [moduleType, setModuleType] = useState(null);

  useEffect(() => {
    view
      .getContext()
      .then((ctx) => {
        const type = ctx?.extension?.type || '';
        if (type === 'macro' || type === 'confluence:macro') {
          setModuleType('confluenceMacro');
        } else if (type === 'jira:issuePanel' || ctx?.extension?.issue?.key) {
          setModuleType('issuePanel');
        } else {
          setModuleType('globalPage');
        }
      })
      .catch(() => {
        setModuleType('globalPage');
      });
  }, []);

  if (!moduleType) {
    return (
      <div className="dg-spinner-wrap">
        <div className="dg-spinner" />
      </div>
    );
  }

  if (moduleType === 'confluenceMacro') return <ConfluenceMacroView />;
  if (moduleType === 'issuePanel') return <IssuePanelView />;
  return <HubView />;
}
