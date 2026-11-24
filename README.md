# Dispatch

Dispatch is a Windows desktop workspace where Claude Code and OpenAI Codex work on the same project side by side. They share MCP tools, lock what they're editing, ask each other questions and hand each other tasks. It was built for Roblox games, but any folder works.

Both agents run through their official CLIs on your own subscriptions, with no API keys. The models run in the cloud. Dispatch, its coordinator and the MCP tools run on your machine.

## What it does

- **One window, two agents.** Every Claude and Codex session is listed live, with transcripts that look like each CLI, subagents and workflows included.
- **Delegation.** Either agent can hand the other a task, follow it up or cancel it, and get its result.
- **Shared tools.** Both agents use the same coordinator over MCP: file, Studio and browser locks, questions to you, desktop notifications, and screenshot, mouse and keyboard tools.
- **Per-chat model and effort.** Each chat keeps the model it was started with, and Default names the model it actually runs.
- **An editor beside the chat.** It has a file explorer that marks files each agent changed, and a chat that sees the open file and the selection.
- **Plan limits.** Context and weekly limits show when they matter, and free limit resets can be claimed (experimental).

## Requirements

- Windows 10 or 11
- [Node.js](https://nodejs.org) 22.13 or later
- [Claude Code](https://docs.anthropic.com/claude-code), signed in with a Claude plan
- [Codex CLI](https://github.com/openai/codex), signed in with a ChatGPT plan

## Safety

**Full access is on by default.** Claude Code runs with `--dangerously-skip-permissions` and Codex runs with no sandbox, so either one can run any command, edit any file and, through Dispatch's desktop tools, use your mouse and keyboard without asking. That is the point on your own machine, but know it before you start.

The switch at the end of every prompt bar turns full access off for all agents at once. With it off, the agents read and edit the project's files freely, but ask you before they run a command, edit a file outside the project or use another tool. You answer Allow, Always allow or Deny in the session. A deny doesn't stop the agent. It's told you said no and carries on. Settings lists everything you always allowed, each with a Remove button.

The coordinator only listens on `127.0.0.1` and refuses requests from other websites.

## Subscriptions

Dispatch drives the official CLIs on your own logins, so its use counts against your plans' limits. Anthropic's rules for using a Claude subscription from other apps have changed several times. Check the current terms before you rely on it.

The free limit resets feature is **experimental**. For Claude it uses endpoints that aren't public, and for Codex it uses parts of the app server that Codex labels experimental. Either can change or stop working at any time.

## Install

There are no prebuilt downloads yet. Build the installer from source:

```
npm install
npm run dist
```

The installer is written to `packages/desktop/release/Dispatch-Setup-<version>.exe`. It isn't code-signed, so Windows SmartScreen warns the first time: choose More info → Run anyway.

## Run from source

```
npm install
npm start
```

`npm start` builds everything and opens the desktop app. `npm run serve` runs only the coordinator, at http://127.0.0.1:4100.

## Development

```
npm run typecheck
npm test
```

Each system has its own doc:

| Doc | Covers |
|---|---|
| [docs/architecture.md](docs/architecture.md) | How the coordinator, the agents and the shared tools fit together |
| [docs/coordinator.md](docs/coordinator.md) | The coordinator: config, API, projects, the workflow briefing, full access |
| [docs/dashboard.md](docs/dashboard.md) | The dashboard UI |
| [docs/desktop.md](docs/desktop.md) | The Electron app and the installer |
| [docs/platform.md](docs/platform.md) | Verified facts about the CLIs, subscriptions and MCP servers |
| [docs/roadmap.md](docs/roadmap.md) | Build phases and their status |
| [docs/ci.md](docs/ci.md) | The checks that run on every push |

The code rules every contributor follows, human or agent, are in [CLAUDE.md](CLAUDE.md). [AGENTS.md](AGENTS.md) is the same file, for Codex.

## License

[MIT](LICENSE)
