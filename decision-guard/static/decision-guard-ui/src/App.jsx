import React, { useEffect, useState } from 'react';
import { view } from '@forge/bridge';
import HubView from './HubView';
import IssuePanelView from './IssuePanelView';

export default function App() {
  const [moduleType, setModuleType] = useState(null);

  useEffect(() => {
    view
      .getContext()
      .then((ctx) => {
        const type = ctx?.extension?.type || '';
        if (type === 'jira:issuePanel' || ctx?.extension?.issue?.key) {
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
      <div className="spinner-wrap">
        <div className="spinner" />
      </div>
    );
  }

  return moduleType === 'issuePanel' ? <IssuePanelView /> : <HubView />;
}
