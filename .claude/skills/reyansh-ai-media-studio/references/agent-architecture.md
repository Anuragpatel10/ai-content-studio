# Agents and specialists

An agent is an object with an `id`, tools, retry rules, a lane and `actions`. An action has a zod `input` and `output`, a timeout, `run`, and optional `validate` and `problems`. It runs only while a task needs it.

**Specialists** (`movie/src/specialists.ts`) are the roles people see: Script Writer, Colorist, Lip-Sync Specialist. Each lists the actions that do its work and a status: `implemented`, `partial` or `planned`. A test fails when a role names an action that does not exist, or when an action belongs to no role.

## Add a capability

1. Add the action to the agent that fits, with schemas and a timeout. Create an agent only for a new kind of work (then also in `AGENT_IDS` and `agents/index.ts`).
2. Put it in the graph: a new version of the production steps (`movie/src/steps.ts`), `story` for 3D and `slides` for the other modes. Never edit a published version. Name what it waits for.
3. Point the specialist to it and set an honest status.
4. Test it with real input. `test/helpers.ts` has a database and fake agents.

Read other results with `ctx.dep(key)`, save with `ctx.save`, report money with `ctx.cost`, ask `ctx.budget()` before spending, and pass `ctx.signal` to everything that waits.
More on messages and queues: [agent-architecture of image-to-3d-video](../../image-to-3d-video/references/agent-architecture.md).
