import { useCallback, useEffect, useRef, useState } from 'react';
import { router, rovo, view } from '@forge/bridge';
import type {
  CreateRemediationResponse,
  HubOverviewResponse,
  MigrateSupersedeResponse,
} from '../../../../src/shared/types';
import { errorMessage, invokeHub } from '../api/hub';

export interface Toast {
  id: number;
  kind: 'info' | 'error';
  text: string;
}

export interface HubActions {
  reload: () => Promise<void>;
  changeProject: (projectKey: string) => void;
  openTicket: (issueKey: string) => void;
  openUrl: (url: string) => void;
  resyncTicket: (issueKey: string) => Promise<void>;
  resyncSpecTickets: (pageId: string) => Promise<void>;
  resyncAll: () => Promise<void>;
  dismissOutdated: () => Promise<void>;
  createRemediation: (issueKey: string, pageId: string) => Promise<void>;
  migrateSuperseded: (oldPageId: string) => Promise<string | null>;
  askRovo: (prompt: string) => Promise<void>;
  dismissToast: () => void;
}

export interface HubState {
  data: HubOverviewResponse | null;
  loading: boolean;
  busyKey: string | null;
  loadError: string | null;
  toast: Toast | null;
  rovoAvailable: boolean;
  projectKey: string;
  lockedProject: string | null;
}

export function useHub(): HubState & HubActions {
  const [data, setData] = useState<HubOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [rovoAvailable, setRovoAvailable] = useState(false);
  const [projectKey, setProjectKey] = useState('');
  const [lockedProject, setLockedProject] = useState<string | null>(null);
  const toastId = useRef(0);
  const projectRef = useRef('');

  const notify = useCallback((kind: Toast['kind'], text: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, kind, text });
  }, []);

  const load = useCallback(async (proj: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await invokeHub<HubOverviewResponse>('getHubOverview', {
        projectKey: proj || undefined,
      });
      setData(res);
    } catch (err) {
      setLoadError(errorMessage(err, 'Could not load the Architect Hub.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    rovo
      .isEnabled()
      .then(setRovoAvailable)
      .catch(() => setRovoAvailable(false));
    view
      .getContext()
      .then((ctx) => {
        const ext = ctx?.extension as { project?: { key?: string } } | undefined;
        const key = ext?.project?.key?.toUpperCase() ?? null;
        if (key) {
          setLockedProject(key);
          setProjectKey(key);
          projectRef.current = key;
        }
        return load(key ?? '');
      })
      .catch(() => load(''));
  }, [load]);

  useEffect(() => {
    if (!toast || toast.kind === 'error') return undefined;
    const timer = setTimeout(() => setToast((t) => (t?.id === toast.id ? null : t)), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const run = useCallback(
    async <T,>(key: string, fn: () => Promise<T>, failText: string): Promise<T | null> => {
      setBusyKey(key);
      try {
        return await fn();
      } catch (err) {
        notify('error', errorMessage(err, failText));
        return null;
      } finally {
        setBusyKey(null);
      }
    },
    [notify]
  );

  const scoped = () => ({ projectKey: projectRef.current || undefined });

  const actions: HubActions = {
    reload: () => load(projectRef.current),
    changeProject: (next) => {
      projectRef.current = next;
      setProjectKey(next);
      void load(next);
    },
    openTicket: (issueKey) => void router.open(`/browse/${issueKey}`),
    openUrl: (url) => {
      if (url) void router.open(url);
    },
    resyncTicket: async (issueKey) => {
      const res = await run(
        `ticket:${issueKey}`,
        () => invokeHub<HubOverviewResponse>('resyncTicket', { issueKey, ...scoped() }),
        `Could not re-scan ${issueKey}.`
      );
      if (res) {
        setData(res);
        notify('info', `Re-scanned ${issueKey}.`);
      }
    },
    resyncSpecTickets: async (pageId) => {
      const res = await run(
        `spec:${pageId}`,
        () => invokeHub<HubOverviewResponse>('resyncSpecTickets', { pageId, ...scoped() }),
        'Could not re-sync the affected tickets.'
      );
      if (res) {
        setData(res);
        notify('info', 'Re-synced the tickets linked to this spec.');
      }
    },
    resyncAll: async () => {
      const res = await run(
        'all',
        async () => {
          let offset = 0;
          let latest: HubOverviewResponse | null = null;
          for (let round = 0; round < 10; round += 1) {
            const page = await invokeHub<HubOverviewResponse>('resyncAllTickets', {
              ...scoped(),
              ...(offset > 0 ? { offset } : {}),
            });
            latest = page;
            setData(page);
            if (!page.resyncProgress || page.resyncProgress.remaining <= 0) {
              break;
            }
            offset = page.resyncProgress.nextOffset;
          }
          return latest!;
        },
        'Could not re-scan the tracked tickets.'
      );
      if (res) {
        setData(res);
        notify('info', `Re-scanned ${res.totals.tickets} tracked tickets.`);
      }
    },
    dismissOutdated: async () => {
      const res = await run(
        'dismiss',
        () => invokeHub<HubOverviewResponse>('dismissOutdatedAcrossProject', scoped()),
        'Could not dismiss outdated specs.'
      );
      if (res) {
        setData(res);
        notify('info', 'Removed outdated specs from the affected tickets.');
      }
    },
    createRemediation: async (issueKey, pageId) => {
      const res = await run(
        `remediate:${issueKey}`,
        () =>
          invokeHub<CreateRemediationResponse>('createDriftRemediation', {
            issueKey,
            pageId,
            ...scoped(),
          }),
        `Could not create a remediation ticket for ${issueKey}.`
      );
      if (res) notify('info', `Created ${res.createdKey}: ${res.summary}`);
    },
    migrateSuperseded: async (oldPageId) => {
      const res = await run(
        `migrate:${oldPageId}`,
        () =>
          invokeHub<{ migration: MigrateSupersedeResponse; overview: HubOverviewResponse }>(
            'migrateSupersededSpec',
            { oldPageId, ...scoped() }
          ),
        'The supersede migration failed.'
      );
      if (!res) return null;
      setData(res.overview);
      const { migratedTicketKeys, skippedTicketKeys, newPageTitle } = res.migration;
      notify(
        'info',
        `Moved ${migratedTicketKeys.length} active tickets to "${newPageTitle}"${
          skippedTicketKeys.length > 0 ? `, skipped ${skippedTicketKeys.length} done` : ''
        }.`
      );
      return res.migration.newPageId;
    },
    askRovo: async (prompt) => {
      try {
        await rovo.open({
          type: 'forge',
          agentKey: 'specguard-rovo-agent',
          agentName: 'SpecGuard Architect',
          prompt,
        });
      } catch (err) {
        notify('error', errorMessage(err, 'Could not open Rovo chat.'));
      }
    },
    dismissToast: () => setToast(null),
  };

  return {
    data,
    loading,
    busyKey,
    loadError,
    toast,
    rovoAvailable,
    projectKey,
    lockedProject,
    ...actions,
  };
}
