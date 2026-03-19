import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import dotenv from 'dotenv';

dotenv.config();

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const POLL_INTERVAL_MS = Number(process.env.POLL_INTERVAL_MS || 600_000);
const STATE_FILE = process.env.STATE_FILE || './state.json';
const OUTPUT_MODE = process.env.OUTPUT_MODE || 'stdout';
const WEBHOOK_URL = process.env.WEBHOOK_URL || '';
const WEBHOOK_BEARER_TOKEN = process.env.WEBHOOK_BEARER_TOKEN || '';
const HOOK_CHANNEL = process.env.HOOK_CHANNEL || 'telegram';
const HOOK_TO = process.env.HOOK_TO || '';
const REVIEW_LANGUAGE = process.env.REVIEW_LANGUAGE || 'pt-BR';
const REPO_ALLOWLIST = new Set(
  (process.env.REPO_ALLOWLIST || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

if (!GITHUB_TOKEN) {
  console.error('Missing GITHUB_TOKEN');
  process.exit(1);
}

function ensureState() {
  const full = path.resolve(STATE_FILE);
  if (!fs.existsSync(full)) {
    fs.writeFileSync(full, JSON.stringify({ seen: {} }, null, 2));
  }
  return full;
}

function readState() {
  const full = ensureState();
  return JSON.parse(fs.readFileSync(full, 'utf8'));
}

function writeState(state) {
  const full = ensureState();
  fs.writeFileSync(full, JSON.stringify(state, null, 2));
}

async function gh(pathname) {
  const res = await fetch(`https://api.github.com${pathname}`, {
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'github-pr-poller',
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub API ${res.status}: ${text}`);
  }

  return res.json();
}

function isPullRequestNotification(n) {
  const type = n?.subject?.type;
  const reason = n?.reason || '';
  return type === 'PullRequest' || ['review_requested', 'comment', 'author', 'mention', 'assign', 'subscribed', 'state_change'].includes(reason);
}

function isAllowedRepo(fullName) {
  if (!REPO_ALLOWLIST.size) return true;
  return REPO_ALLOWLIST.has(fullName);
}

function compactNotification(n) {
  return {
    type: 'github.pr.notification',
    reason: n.reason,
    repo: n.repository?.full_name,
    subjectTitle: n.subject?.title,
    prUrl: n.subject?.url?.replace('api.github.com/repos', 'github.com').replace('/pulls/', '/pull/'),
    notificationId: n.id,
    updatedAt: n.updated_at,
    unread: n.unread,
  };
}

async function emit(event) {
  if (OUTPUT_MODE === 'stdout') {
    console.log(JSON.stringify(event));
  }

  if (WEBHOOK_URL) {
    const headers = { 'content-type': 'application/json' };
    if (WEBHOOK_BEARER_TOKEN) {
      headers.Authorization = `Bearer ${WEBHOOK_BEARER_TOKEN}`;
    }

    const payload = WEBHOOK_URL.includes('/hooks/agent')
      ? {
          name: 'GitHub PR Poller',
          agentId: 'main',
          wakeMode: 'now',
          deliver: true,
          channel: HOOK_CHANNEL,
          to: HOOK_TO || undefined,
          message: `Novo evento de PR detectado. Analise este pull request e responda em ${REVIEW_LANGUAGE} com este formato exato: título, link, resumo da descrição, possíveis problemas, comentários sugeridos, e uma linha final pedindo minha decisão (aprovar, não aprovar, comentar, não comentar). Seja objetivo e útil.\n\nRepo: ${event.repo}\nRazão: ${event.reason}\nTítulo: ${event.subjectTitle}\nPR: ${event.prUrl}`,
        }
      : event;

    const res = await fetch(WEBHOOK_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const text = await res.text();
      console.error(`Webhook failed ${res.status}: ${text}`);
    }
  }
}

async function pollOnce() {
  const state = readState();
  const notifications = await gh('/notifications?all=false&participating=false&per_page=50');

  for (const n of notifications) {
    const repo = n.repository?.full_name;
    if (!repo || !isAllowedRepo(repo)) continue;
    if (!isPullRequestNotification(n)) continue;

    const seenUpdatedAt = state.seen[n.id];
    if (seenUpdatedAt && seenUpdatedAt === n.updated_at) continue;

    const event = compactNotification(n);
    await emit(event);
    state.seen[n.id] = n.updated_at;
  }

  writeState(state);
}

async function main() {
  console.log(`github-pr-poller started; polling every ${POLL_INTERVAL_MS} ms`);
  await pollOnce();
  setInterval(() => {
    pollOnce().catch((err) => console.error('[poll]', err.message));
  }, POLL_INTERVAL_MS);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
