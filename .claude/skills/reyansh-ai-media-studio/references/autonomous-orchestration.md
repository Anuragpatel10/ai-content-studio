# Autonomy, limits, repair

| Level | Stops for a person at |
|---|---|
| `autonomous` (default) | nothing |
| `supervised` | creative brief, script, final film |
| `manual` | every checkpoint |

**Limits** (`movie/src/media.ts`): usd 0, credits 0, 60 Claude calls, 240 minutes of work, 2 repairs. At a limit running tasks finish, the film pauses and says which limit. Raise it in the dashboard, then resume. `usd: 0` stops paid work, not free work.

**Repair.** A review returns problems; each may name the task that caused it. The orchestrator redoes that task with the note, then everything built on it, then the review. It stops after the allowed number. It never redoes work a person approved. Critical problems that remain fail the film; minor ones stay in the report. Records: `movie_repairs`.

**Memory** (`movie_memory`): decisions of the person and repairs that worked go into later prompts of the same film only. Shared memory holds only run times and failures of tools.

**Recovery.** Each task is claimed in MongoDB with a run id and a heartbeat. After a crash it goes back in line after 45 seconds. A message sent twice does no harm. With RabbitMQ, messages nobody can handle go to `movie.dead`.

**Events.** Log entries have an `event`: `production.started`, `task.completed`, `task.failed`, `approval.requested`, `repair.started`, `limit.reached`, `production.completed` and more. Use them, not the message text. They are in `movie_production_logs`.
