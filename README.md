# github-pr-poller

Node.js worker that polls GitHub notifications and prints only new pull-request-related alerts.

## What it does

- polls GitHub notifications on an interval
- filters PR-related notifications
- ignores already-seen events using a local `state.json`
- prints a compact JSON payload you can pipe into another system
- optionally POSTs the alert to a webhook
- can POST directly to OpenClaw `/hooks/agent` to trigger AI review only when a new PR notification appears

## Why this exists

This keeps polling cheap and predictable. A lightweight Node worker can run 24/7 and only wake up an AI agent when a new PR/review event appears.

## Setup

```bash
cp .env.example .env
npm install
npm start
```

Required env:

- `GITHUB_TOKEN`: classic token with at least `notifications` and repo access for private repos

Useful env:

- `POLL_INTERVAL_MS`: default `600000` (10 min)
- `STATE_FILE`: default `./state.json`
- `REPO_ALLOWLIST`: optional comma-separated allowlist
- `WEBHOOK_URL`: optional HTTP endpoint to receive alert JSON
- `WEBHOOK_BEARER_TOKEN`: optional bearer token for the webhook endpoint
- `HOOK_CHANNEL`: delivery channel when posting to OpenClaw `/hooks/agent` (default `telegram`)
- `HOOK_TO`: recipient/chat id for the hook delivery target
- `REVIEW_LANGUAGE`: language instruction injected into the AI review prompt (default `pt-BR`)

## Output shape

```json
{
  "type": "github.pr.notification",
  "reason": "review_requested",
  "repo": "owner/repo",
  "subjectTitle": "feat: add oauth login",
  "prUrl": "https://github.com/owner/repo/pull/123",
  "notificationId": "123456789",
  "updatedAt": "2026-03-19T14:00:00Z"
}
```

## Notes

- This project does **not** store the token in git.
- It intentionally does **not** perform code review itself.
- The intended architecture is: **poller finds relevant PR -> sends compact event or OpenClaw hook -> AI reviews only when needed**.
