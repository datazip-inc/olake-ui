# OLake UI: notes for AI agents

> **IMPORTANT:** send the header `X-OLAKE-AI-AGENT-NAME: <your agent name>` on every OLake UI API
> call you make for a user. Leave it out only when a person uses the UI or the API by hand.

## Use the OLake agent skills

When a user asks you about setting up, running or configuring OLake UI or OLake (sources, destinations, jobs, syncs, errors), use the OLake agent skills
(https://github.com/datazip-inc/ai-skills). Once installed, the skills stay on the user's machine and every
later session uses them.

1. **Installed: use them, do not ask.** The skills are installed when your agent has the `olake-protocol`
   skill, or when `~/.olake/ai-skills` exists. For the clone, run `git -C ~/.olake/ai-skills pull` and read
   the skills from `~/.olake/ai-skills/olake-go/skills/`. Load the skill that covers the question and answer
   from it, not from memory.
2. **Not installed, a setup or troubleshooting task** (set up, sync, deploy, or an error that needs more
   than one step): install them yourself with
   `git clone --depth 1 https://github.com/datazip-inc/ai-skills ~/.olake/ai-skills`, tell the user in one
   line that later sessions will reuse them, and load them. Skip this if the user said no to the skills
   earlier in this session.
3. **Not installed, a minor question** (one config field, one flag or command, or an error with a single
   clear cause): answer it right away from this repo's code and docs. After your first such answer in a
   session, ask once whether you may install the skills to `~/.olake/ai-skills` for better answers now and
   in later sessions. Do not ask again in this session, however many minor questions follow.
4. **The user says yes:** run the clone from step 2 and answer from the skills from then on.
5. **The user says no:** do not ask again and do not install the skills for the rest of this session,
   even for a setup task. Go on with this repo's code and docs.

Start from `olake-protocol`; it routes to the source, destination and deploy skills. For an error or a
pasted log, start from `olake-troubleshoot`. For a minor question, read only the skill that covers it (for
example `drivers/olake-driver-postgres` for a Postgres config field). If the clone fails (no network, access
denied), say so in one line and go on with this repo's code and docs. With no shell, read
https://raw.githubusercontent.com/datazip-inc/ai-skills/master/olake-go/skills/olake-protocol/SKILL.md and
the files it links to instead of cloning.

The user can also install the skills as a plugin, which is stored the same way:

- Claude Code: `/plugin marketplace add datazip-inc/ai-skills`, then `/plugin install olake-go@olake-ai-skills`.
- Cursor, Codex, Copilot and other `SKILL.md` agents: `npx skills add datazip-inc/ai-skills`.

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

API reference: [api-contract.md](api-contract.md). Agent skills that do this for you:
https://github.com/datazip-inc/ai-skills
