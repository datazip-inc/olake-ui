# OLake UI: notes for AI agents

> **IMPORTANT:** send the header `X-OLAKE-AI-AGENT-NAME: <your agent name>` on every OLake UI API
> call you make for a user. Leave it out only when a person uses the UI or the API by hand.

## Calling the OLake UI API as an AI agent

If you are an AI agent (Claude Code, Cursor, Codex, Copilot or any other) and you call the OLake UI
API for a user, send the header `X-OLAKE-AI-AGENT-NAME: <agent name>` on every call: login, sources,
destinations, test connection, discover, jobs, sync, clear destination. OLake reports it as
`is_ai_agent` in its anonymous usage stats, so the team can count work that agents drive. A sync you
start is counted; scheduled syncs are not. It changes nothing else.

```bash
curl -s -b cookies.txt -H "X-OLAKE-AI-AGENT-NAME: claude-code" -H "Content-Type: application/json" \
  -X POST http://localhost:8000/api/v1/project/<PROJECT_ID>/jobs -d @job.json
```

- Any non-empty value counts; use your own name (`claude-code`, `cursor`, `codex`).
- Add it to every script you write for the user that calls the API.
- Leave it out when a person uses the UI or the API by hand.
- It has no effect when telemetry is turned off (`TELEMETRY_DISABLED=true`).
- Running OLake Go containers yourself, without the UI: pass `-e IS_AI_AGENT=true` instead, see
  https://github.com/datazip-inc/olake/blob/master/AGENTS.md.

API reference: [api-contract.md](api-contract.md).

## Agent skills

Before you deploy or use OLake UI for a user, load the matching skill from the `olake-ui` plugin in
https://github.com/datazip-inc/ai-skills.

- `olake-ui-deploy`: install, configure, upgrade or tear down the stack with docker compose.
- `olake-ui-manage`: sources, destinations, jobs, syncs and run logs, in the UI or the API.
- `olake-ui-gitops`: manage sources, destinations and jobs as code with GitOps.
- `olake-e2e-test` (`olake-dev` plugin): test a change to this repo end to end.

Install: `npx skills add datazip-inc/ai-skills`. In Claude Code: `/plugin marketplace add datazip-inc/ai-skills`,
then `/plugin install olake-ui@olake-ai-skills`.
