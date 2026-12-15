import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';

const CONF_ROOT_KEY = 'confluence:root-page';

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildConfluenceStorageHtml(decision) {
  const statusColor = decision.status === 'Active' ? 'Green' : 'Grey';
  const dosHtml = (decision.dos || []).length
    ? `<h3>Required Practices (Do)</h3><ul>${decision.dos
        .map((d) => `<li>${escapeXml(d)}</li>`)
        .join('')}</ul>`
    : '';
  const dontsHtml = (decision.donts || []).length
    ? `<h3>Prohibited Practices (Don't)</h3><ul>${decision.donts
        .map((d) => `<li>${escapeXml(d)}</li>`)
        .join('')}</ul>`
    : '';
  const tagsHtml = (decision.tags || []).length
    ? `<p><strong>Tags:</strong> ${escapeXml(decision.tags.join(', '))}</p>`
    : '';
  const forbiddenHtml = (decision.forbiddenTerms || []).length
    ? `<p><strong>Conflict Triggers:</strong> ${decision.forbiddenTerms
        .map((t) => `<code>${escapeXml(t)}</code>`)
        .join(', ')}</p>`
    : '';

  return [
    `<ac:structured-macro ac:name="info"><ac:rich-text-body>`,
    `<p><strong>Decision ID:</strong> <code>${escapeXml(decision.id)}</code> &nbsp;|&nbsp; `,
    `<strong>Category:</strong> ${escapeXml(decision.category)} &nbsp;|&nbsp; `,
    `<strong>Status:</strong> <ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">${statusColor}</ac:parameter><ac:parameter ac:name="title">${escapeXml(decision.status)}</ac:parameter></ac:structured-macro></p>`,
    `</ac:rich-text-body></ac:structured-macro>`,
    `<h2>Summary &amp; Rationale</h2>`,
    `<p>${escapeXml(decision.summary)}</p>`,
    dosHtml,
    dontsHtml,
    forbiddenHtml,
    tagsHtml,
    `<hr/><p><em>Managed by DecisionGuard · Synced automatically to Jira tickets, Rovo AI, and Forge MCP.</em></p>`
  ].join('\n');
}

export async function getDefaultConfluenceSpace() {
  try {
    const res = await api
      .asApp()
      .requestConfluence(route`/wiki/api/v2/spaces?limit=10`, {
        headers: { Accept: 'application/json' }
      });
    if (!res.ok) {
      console.error('[Confluence] Failed to list spaces:', res.status);
      return null;
    }
    const data = await res.json();
    const spaces = data.results || [];
    // Prefer a global (non-personal) space if available
    const preferred =
      spaces.find((s) => s.type === 'global') || spaces[0] || null;
    return preferred;
  } catch (err) {
    console.error('[Confluence] getDefaultConfluenceSpace error:', err);
    return null;
  }
}

export async function ensureRootDecisionsPage() {
  const cached = await kvs.get(CONF_ROOT_KEY);
  if (cached?.pageId && cached?.spaceId) {
    // Verify it still exists
    try {
      const check = await api
        .asApp()
        .requestConfluence(route`/wiki/api/v2/pages/${cached.pageId}`, {
          headers: { Accept: 'application/json' }
        });
      if (check.ok) return cached;
    } catch (e) {
      // recreate below
    }
  }

  const space = await getDefaultConfluenceSpace();
  if (!space) return null;

  // Check if "DecisionGuard Specs" page already exists in this space
  try {
    const searchRes = await api
      .asApp()
      .requestConfluence(
        route`/wiki/api/v2/spaces/${space.id}/pages?title=${'DecisionGuard Specs'}&limit=5`,
        { headers: { Accept: 'application/json' } }
      );
    if (searchRes.ok) {
      const searchData = await searchRes.json();
      const existing = (searchData.results || [])[0];
      if (existing) {
        const root = {
          pageId: existing.id,
          spaceId: space.id,
          spaceKey: space.key,
          webUrl: existing._links?.webui || ''
        };
        await kvs.set(CONF_ROOT_KEY, root);
        return root;
      }
    }
  } catch (e) {
    // continue to create
  }

  // Create root "DecisionGuard Specs" page
  const createRes = await api
    .asApp()
    .requestConfluence(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        spaceId: space.id,
        status: 'current',
        title: 'DecisionGuard Specs',
        body: {
          representation: 'storage',
          value:
            '<p>Central library of Architecture Decisions (ADRs), Business Analysis rules, Security constraints, and API contracts managed by <strong>DecisionGuard</strong>. Every child page here is automatically synced to Jira tickets, Rovo AI, and Forge MCP.</p>'
        }
      })
    });

  if (!createRes.ok) {
    console.error('[Confluence] Failed to create root page:', createRes.status, await createRes.text());
    return null;
  }

  const created = await createRes.json();
  const root = {
    pageId: created.id,
    spaceId: space.id,
    spaceKey: space.key,
    webUrl: created._links?.webui || ''
  };
  await kvs.set(CONF_ROOT_KEY, root);
  return root;
}

export async function addConfluenceLabels(pageId, labels) {
  if (!pageId || !labels || labels.length === 0) return false;
  const cleanLabels = Array.from(
    new Set(
      labels
        .map((l) =>
          String(l || '')
            .toLowerCase()
            .replace(/[^a-z0-9_-]+/g, '-')
            .replace(/^-+|-+$/g, '')
        )
        .filter((l) => l.length >= 2)
    )
  );
  if (cleanLabels.length === 0) return false;

  try {
    const res = await api
      .asApp()
      .requestConfluence(route`/wiki/rest/api/content/${pageId}/label`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(
          cleanLabels.map((name) => ({ prefix: 'global', name }))
        )
      });
    if (!res.ok) {
      console.error('[Confluence] Label add failed:', res.status);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[Confluence] addConfluenceLabels error:', err);
    return false;
  }
}

export async function getConfluencePageLabels(pageId) {
  try {
    const res = await api
      .asApp()
      .requestConfluence(route`/wiki/api/v2/pages/${pageId}/labels?limit=25`, {
        headers: { Accept: 'application/json' }
      });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).map((l) => l.name);
  } catch (err) {
    return [];
  }
}

export async function publishDecisionToConfluence(decision) {
  const root = await ensureRootDecisionsPage();
  if (!root) {
    return { ok: false, error: 'Confluence space not available' };
  }

  const pageTitle = `${decision.id}: ${decision.title}`;
  const html = buildConfluenceStorageHtml(decision);

  try {
    let pageId = decision.confluencePageId || null;
    let baseUrl = '';
    let webui = '';

    // Try updating existing Confluence page if we already linked it
    if (pageId) {
      const getRes = await api
        .asApp()
        .requestConfluence(route`/wiki/api/v2/pages/${pageId}`, {
          headers: { Accept: 'application/json' }
        });
      if (getRes.ok) {
        const existing = await getRes.json();
        const nextVersion = (existing.version?.number || 1) + 1;
        const updRes = await api
          .asApp()
          .requestConfluence(route`/wiki/api/v2/pages/${pageId}`, {
            method: 'PUT',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              id: pageId,
              status: 'current',
              title: pageTitle,
              body: {
                representation: 'storage',
                value: html
              },
              version: {
                number: nextVersion,
                message: `Synced from DecisionGuard (${decision.id})`
              }
            })
          });
        if (updRes.ok) {
          const updated = await updRes.json();
          baseUrl = updated._links?.base || '';
          webui = updated._links?.webui || '';
        } else {
          pageId = null;
        }
      } else {
        pageId = null;
      }
    }

    // Otherwise check if a page with the same title already exists under this space
    if (!pageId) {
      const findRes = await api
        .asApp()
        .requestConfluence(
          route`/wiki/api/v2/spaces/${root.spaceId}/pages?title=${pageTitle}&limit=5`,
          { headers: { Accept: 'application/json' } }
        );
      if (findRes.ok) {
        const found = await findRes.json();
        const match = (found.results || [])[0];
        if (match) {
          pageId = match.id;
          baseUrl = found._links?.base || '';
          webui = match._links?.webui || '';
        }
      }
    }

    // Create new Confluence page if still not found
    if (!pageId) {
      const createRes = await api
        .asApp()
        .requestConfluence(route`/wiki/api/v2/pages`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            spaceId: root.spaceId,
            parentId: root.pageId,
            status: 'current',
            title: pageTitle,
            body: {
              representation: 'storage',
              value: html
            }
          })
        });
      if (!createRes.ok) {
        const errText = await createRes.text();
        console.error('[Confluence] Create decision page failed:', createRes.status, errText);
        return { ok: false, error: `HTTP ${createRes.status}` };
      }
      const created = await createRes.json();
      pageId = created.id;
      baseUrl = created._links?.base || '';
      webui = created._links?.webui || '';
    }

    // Stamp Confluence labels: decision-guard, decision ID, category
    await addConfluenceLabels(pageId, [
      'decision-guard',
      decision.id,
      decision.category,
      decision.status === 'Active' ? 'active-spec' : 'superseded-spec'
    ]);

    const confluenceUrl = baseUrl && webui ? `${baseUrl}${webui}` : webui || '';
    return {
      ok: true,
      confluencePageId: pageId,
      confluenceUrl
    };
  } catch (err) {
    console.error('[Confluence] publishDecisionToConfluence error:', err);
    return { ok: false, error: err.message };
  }
}
