import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const errors = [];
const checks = [];

function check(label, ok, failureMessage) {
  if (ok) {
    checks.push(`PASS: ${label}`);
  } else {
    errors.push(`FAIL: ${label} — ${failureMessage}`);
  }
}

// 1. Required specification files must remain present
for (const doc of ['PROJECT_OUTLINE.md', 'ARCHITECTURE.md', 'BUSINESS_ANALYSIS.md', 'AGENTS.md']) {
  const fullPath = path.join(rootDir, doc);
  check(`Doc exists (${doc})`, fs.existsSync(fullPath), `Missing required document ${doc}`);
}

// 2. Forge manifest policy checks (NFR-01: zero @forge/llm, zero external egress)
const manifestPath = path.join(rootDir, 'forge-app', 'manifest.yml');
if (fs.existsSync(manifestPath)) {
  const manifest = fs.readFileSync(manifestPath, 'utf8');
  const hasLlmModule = /^\s*llm\s*:/m.test(manifest);
  const hasExternalEgress = /^\s*external\s*:/m.test(manifest);

  check(
    'NFR-01: No Forge LLM module in manifest.yml',
    !hasLlmModule,
    'Found `llm:` module in forge-app/manifest.yml (violates zero Forge LLM billing policy)'
  );
  check(
    'NFR-01: No external fetch egress in manifest.yml',
    !hasExternalEgress,
    'Found `external:` egress permission in forge-app/manifest.yml (violates Runs on Atlassian zero-egress policy)'
  );
} else {
  checks.push('SKIP: forge-app/manifest.yml not scaffolded yet');
}

// 3. Dependency policy checks (NFR-01: no @forge/llm or external LLM SDKs)
const bannedPackages = [
  '@forge/llm',
  'openai',
  '@anthropic-ai/sdk',
  '@google/genai',
  '@google/generative-ai',
];

const forgePkgPath = path.join(rootDir, 'forge-app', 'package.json');
if (fs.existsSync(forgePkgPath)) {
  const pkg = JSON.parse(fs.readFileSync(forgePkgPath, 'utf8'));
  const allDeps = {
    ...(pkg.dependencies ?? {}),
    ...(pkg.devDependencies ?? {}),
  };
  const foundBanned = bannedPackages.filter((name) => name in allDeps);
  check(
    'NFR-01: No banned LLM packages in forge-app/package.json',
    foundBanned.length === 0,
    `Found banned dependencies: ${foundBanned.join(', ')}`
  );
} else {
  checks.push('SKIP: forge-app/package.json not scaffolded yet');
}

// 4. Source code scan for @forge/llm imports or leaked API key patterns
const forgeSrcDir = path.join(rootDir, 'forge-app', 'src');
function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

if (fs.existsSync(forgeSrcDir)) {
  const files = walkFiles(forgeSrcDir);
  const badImports = [];
  const possibleSecrets = [];
  const secretRegex = /\b(sk-[A-Za-z0-9]{20,}|AIza[0-9A-Za-z\-_]{30,})\b/;

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    if (content.includes('@forge/llm')) {
      badImports.push(path.relative(rootDir, file));
    }
    if (secretRegex.test(content)) {
      possibleSecrets.push(path.relative(rootDir, file));
    }
  }

  check(
    'NFR-01: No @forge/llm imports in forge-app/src',
    badImports.length === 0,
    `Found @forge/llm import in: ${badImports.join(', ')}`
  );
  check(
    'NFR-04: No hardcoded API keys in forge-app/src',
    possibleSecrets.length === 0,
    `Possible hardcoded API key found in: ${possibleSecrets.join(', ')}`
  );
} else {
  checks.push('SKIP: forge-app/src not scaffolded yet');
}

for (const line of checks) {
  console.log(line);
}

if (errors.length > 0) {
  console.error('\nPolicy gate failed:');
  for (const err of errors) {
    console.error(`  ${err}`);
  }
  process.exit(1);
}

console.log('\nAll policy gates passed.');
