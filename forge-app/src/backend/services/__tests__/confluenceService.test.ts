import { describe, expect, it } from 'vitest';
import { buildCqlQuery, stripConfluenceHtml } from '../confluenceService';

describe('confluenceService helpers', () => {
  it('builds space- and label-scoped CQL with escaped search query', () => {
    const cql = buildCqlQuery(['eng', 'arch'], ['adr', 'ba-spec'], 'webhook "hmac"');
    expect(cql).toContain('type = "page"');
    expect(cql).toContain('space in ("ENG", "ARCH")');
    expect(cql).toContain('label in ("adr", "ba-spec")');
    expect(cql).toContain('title ~ "webhook \\"hmac\\""');
    expect(cql).toContain('ORDER BY lastmodified DESC');
  });

  it('preserves lowercase personal space keys starting with ~ in CQL', () => {
    const personalKey = '~7120209cf31b4da6bd4628a64ca1038fbaaf43';
    const cql = buildCqlQuery([personalKey, 'eng'], ['adr']);
    expect(cql).toContain(`space in ("${personalKey}", "ENG")`);
  });

  it('strips Confluence storage HTML while preserving headings and list items', () => {
    const html = `
      <h2>Decision</h2>
      <ac:structured-macro ac:name="info"><ac:rich-text-body><p>MUST: Use Drizzle ORM</p></ac:rich-text-body></ac:structured-macro>
      <ul><li>MUST NOT: Use Prisma &amp; raw SQL</li></ul>
    `;
    const plain = stripConfluenceHtml(html);
    expect(plain).toContain('Decision');
    expect(plain).toContain('MUST: Use Drizzle ORM');
    expect(plain).toContain('- MUST NOT: Use Prisma & raw SQL');
    expect(plain).not.toContain('<ac:structured-macro');
  });
});
