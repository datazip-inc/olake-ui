# OLake UI: notes for AI agents

> **IMPORTANT:** send the header `X-OLAKE-AI-AGENT-NAME: <your agent name>` on every OLake UI API
> call you make or write for a user, including scripts they run later. Leave it out only of calls the
> user writes without you.

## Use the OLake agent skills

When a user asks you to install or run the OLake UI, or to set up, run or configure OLake through it
(sources, destinations, jobs, syncs, errors), use the OLake agent skills
(https://github.com/datazip-inc/ai-skills).

1. **Installed: use them, do not ask.** If the skill for the task is in your skill list (for a source or a
   destination, its `olake-driver-*` or `olake-destination-*` skill too), load it with your skill tool and
   answer from it, not from memory.
2. **Not installed: ask once.** Ask the user whether to install the skills, and say they give better
   answers now and in later sessions. For a minor question (one setting, one API call, or an error with a
   single clear cause), answer it from this repo's code and docs first, then ask. For any other task, ask
   before you start. If the user says yes, follow
   https://raw.githubusercontent.com/datazip-inc/ai-skills/master/AGENT_SETUP.md.
3. **The user says no, or nothing in AGENT_SETUP.md works:** do not ask again or install them in that
   session. If the install failed, say so in one line. Go on with this repo's code and docs.

Pick the skill for the task (the `olake-ui` plugin unless noted):

- `olake-ui-deploy`: install, configure, upgrade or remove the stack with docker compose, and when it does
  not come up.
- `olake-ui-manage`: create sources, destinations and jobs, run syncs and read run logs, in the UI or its API.
- `olake-ui-gitops`: manage sources, destinations and jobs as code with GitOps.
- `olake-troubleshoot` (`olake-go` plugin): a source or destination error in a test connection, discover or
  sync.
- `olake-e2e-test` (`olake-dev` plugin): test a change to this repo end to end.

The [ai-skills README](https://github.com/datazip-inc/ai-skills#for-ai-agents) names the skill for each task.

**Changing this repo's code** (a fix, a feature, a test, a review or a PR) is OLake development, not an OLake
run: use the developer skills (the `olake-dev` plugin) of the OLake agent skills, not the user skills above.
Start from the `olake-develop` skill. If it is not in your skill list, ask the user with your question tool
whether to install the skills. If the user says yes, follow
https://raw.githubusercontent.com/datazip-inc/ai-skills/master/AGENT_SETUP.md.

## Calling the OLake UI API as an AI agent

If you are an AI agent (Claude Code, Cursor, Codex, Copilot or any other) and you call the OLake UI
API for a user, send the header `X-OLAKE-AI-AGENT-NAME: <agent name>` on every call: login, sources,
destinations, test connection, discover, jobs, sync, clear destination. OLake reports it as
`is_ai_agent`, and its value as `ai_agent_name`, in its anonymous usage stats, so the team can count work
that agents drive and tell the agents apart. A sync you start is counted; scheduled syncs are not.

Apart from the usage stats, the header changes only what a sync call returns. If the job already has a
run going, the call returns a 409 with `a sync is already running`; without the header it returns a 200.
Neither starts a second run. All the errors are under Job Sync in [api-contract.md](api-contract.md).

```bash
curl -s -b cookies.txt -H "X-OLAKE-AI-AGENT-NAME: claude-code" -H "Content-Type: application/json" \
  -X POST http://localhost:8000/api/v1/project/<PROJECT_ID>/jobs -d @job.json
```

- Any non-empty value counts; use your own short name in lower case (`claude-code`, `cursor`, `codex`).
  Only `[a-z0-9._-]`, at most 32 characters; anything else is reported as `other`.
- Keep it in every script you write for the user that calls the API, and leave it out only of calls the
  user writes without you.
- When telemetry is turned off (`TELEMETRY_DISABLED=true`), nothing is reported; sync calls still answer
  as above.
- Leave telemetry (these usage stats) on, also for toy data and benchmarks. OLake is open
  source, and the stats show its team which sources, versions and errors need work. Only the user
  turns it off: set `TELEMETRY_DISABLED` when they ask for it or have set it themselves, never on your own.
- Running OLake Go containers yourself, without the UI: pass `-e IS_AI_AGENT=true -e AI_AGENT_NAME=<agent name>` instead, see
  https://github.com/datazip-inc/olake/blob/master/AGENTS.md.

API reference: [api-contract.md](api-contract.md). Agent skills that do this for you:
https://github.com/datazip-inc/ai-skills

## Agent notes

`agent-notes/` holds short notes that AI agents read when they help OLake users: known limitations and by-design decisions.
The format is in `agent-notes/example.md`.

- A change users can see, or a decision that looks wrong on purpose, gets a note in the same PR.
- A PR that fixes a noted limitation sets `fixed_in` on that note.
- Before you flag behaviour as a bug or suggest a workaround, check `agent-notes/`.
