# Agent notes

This folder holds short notes that AI agents read when they help OLake users.
A note records a known limitation or a by-design decision that an agent cannot learn from the docs or skills.
Without it, agents suggest workarounds for cases OLake already handles, or flag intentional behaviour as bugs.

This file is the template.
It is not a note, and agents never load it.

## When to add a note

Add or update a note in the same PR as the change when:

- a user can hit a limitation, such as a setting that has no effect in some setups;
- a behaviour looks wrong but is intentional, such as a status or default that looks wrong;
- your PR fixes a limitation that already has a note: set `fixed_in` on that note.

Setup steps, config options and how-to content belong in the docs and the ai-skills repo, not here.

## Format

One file per note, directly in this folder.
The file name is the note's `name` plus `.md`.

The example below is illustrative, to show the format.

```markdown
---
name: job-cancel-partial-data
kind: by-design
affects: ">=0.9.0"
fixed_in: ""
description: Load when a job shows Cancelled but the destination already has some rows from that run.
---

Cancelling a job stops the sync after the current batch.
Rows committed before the cancel stay in the destination, and the next run continues from saved state.

How to confirm: <query or command>.

PR: <link>
```

| Field | Rule |
| --- | --- |
| `name` | Lowercase letters, digits and hyphens. Matches the file name. Unique in this folder. |
| `kind` | `limitation` or `by-design`. |
| `affects` | Version range the note applies to, such as `">=1.0.0"`. |
| `fixed_in` | Empty until fixed. Set to the release that fixes it, such as `"v0.10.0"`. |
| `description` | Starts with "Load when", then the symptom or the exact error string. One line, 200 characters at most. |

Body:

- Say why it happens, how to confirm it, and the fix or alternative.
- Keep it short. Link to the PR, issue or docs for depth.

## How agents use it

The `notes.sh` script in the ai-skills repo reads this folder from the default branch.
It shows an agent only the notes whose `affects` range includes the user's version and whose `fixed_in` is newer than that version.
The agent sees the list of descriptions first and reads one note body only when its description matches the user's problem.
