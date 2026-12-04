# Project Rules

These are the core rules for every agent working in this repository. `CLAUDE.md` and `AGENTS.md` are byte-identical copies of this file.

## The project

This is Dispatch, a local desktop workspace where Claude Code and OpenAI Codex work on the same Roblox projects, share MCP tools and delegate tasks to each other. Both run on the user's existing subscriptions, with no API keys needed; Claude can optionally run on an Anthropic API key. The models run in the cloud; the coordinator, the app and the MCP tools run on this machine.

## Docs

- This file holds only rules that apply to both agents. System-specific detail belongs in `docs/`.
- Every system has its own doc in `docs/`. When you change a system, update its doc in the same change. When you add a system, add its doc and list it in the table below.
- `CLAUDE.md` and `AGENTS.md` must stay byte-identical. Edit only one of them per change. Each agent's edit hook copies the change to the other file. If no hook ran (for example, the file was edited outside an agent), run `npm run docs:sync`.

| Doc | Covers |
|---|---|
| [docs/platform.md](docs/platform.md) | Verified facts about subscriptions, CLIs and MCP servers |
| [docs/architecture.md](docs/architecture.md) | How the coordinator, the agents and the shared tools fit together |
| [docs/roadmap.md](docs/roadmap.md) | Build phases, their checks and current status |
| [docs/coordinator.md](docs/coordinator.md) | The coordinator package: running it, config, API, projects, the workflow briefing |
| [docs/dashboard.md](docs/dashboard.md) | The dashboard UI: layout, views, themes, settings, shortcuts |
| [docs/desktop.md](docs/desktop.md) | The Electron app: how it starts and stops the coordinator |
| [docs/agent-docs-sync.md](docs/agent-docs-sync.md) | How `CLAUDE.md` and `AGENTS.md` stay identical |
| [docs/ci.md](docs/ci.md) | The GitHub Actions check that runs on every push |

## Working alongside the other agent

- While the coordinator is running, call `acquire_lock` before you write a file, a Studio instance or a browser profile the other agent may touch. Call `release_lock` when you finish.
- Never revert or rewrite the other agent's work without saying so in your response.
- A delegated task's result is the other agent's report. Verify its claims before you build on them.

## Code standards

### Stack

- TypeScript with the strict settings in `tsconfig.base.json`, on Node 22.13 or later, with npm workspaces.
- `zod` validates every boundary. `node:sqlite` handles persistence. Vitest runs the tests.
- Packages live in `packages/<name>/src`. Each package's doc in `docs/` describes its layout.

### No comments

- Write no comments in code: no inline comments, block comments or JSDoc.
- Names, types and small functions carry the meaning. If code seems to need a comment, rename or extract until it doesn't.
- Tool directives such as `@ts-expect-error` and `eslint-disable` are allowed, but keep each one rare and give the reason in your response.

### OOP when needed

- Use classes where there is real polymorphism or state with a lifecycle, such as agent adapters, repositories and services.
- Everything else is plain functions and plain data types.
- No inheritance beyond interface → implementation.
- No classes made only of static methods, and no singletons. Pass dependencies in through constructors.

### Scalable and futureproof

- Futureproof means clean boundaries at the points known to vary, not speculative features.
- The known variation points are agent providers, agent transports (one-shot or persistent) and lockable resource kinds. Adding a third agent should only take a new `AgentAdapter`.
- Keep everything else concrete until a second use case exists.
- Validate all external input (MCP arguments, HTTP bodies, agent output) with zod, and derive the TypeScript types from those schemas.
- No global mutable state. Load configuration once and pass it down.

### Clean framework

- Have one way to do each thing: one logger, one error hierarchy (`DomainError` and its subclasses) and one config loader.
- Dependencies point inward. Domain code does no I/O. Adapters, storage and transports depend on the domain, never the reverse.
- Throw errors in the domain and map them to MCP or HTTP responses at the edge.
- Keep files small and single-purpose.

## Behavioral guidelines

These guidelines favor caution over speed. For trivial tasks, use judgment.

### Think before coding

- State your assumptions. If a request has more than one interpretation, present them instead of picking one silently.
- If a simpler approach exists, say so, and push back when it's warranted.
- If something is unclear, stop, name what is confusing, and ask.

### Simplicity first

- Write the minimum code that solves the problem. No features beyond what was asked, and no abstractions for single-use code.
- Add no error handling for impossible scenarios.
- If 200 lines could be 50, rewrite them.
- Planned flexibility exists only at the variation points listed above.

### Surgical changes

- Touch only what the task requires, and match the existing style.
- Don't refactor working code. Mention unrelated dead code, but don't delete it.
- Remove imports, variables and functions that your own change made unused.
- Every changed line should trace back to the request.

### Goal-driven execution

- Turn each task into a verifiable goal. For example, "fix the bug" becomes "write a failing test, then make it pass".
- For multi-step work, state a plan with a verification step for each item.

These guidelines are working if diffs contain fewer unneeded changes, there are fewer rewrites caused by overcomplication, and clarifying questions come before implementation.
