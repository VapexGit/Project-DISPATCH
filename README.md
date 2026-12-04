# Dispatch

Dispatch is a Windows desktop workspace where Claude Code and OpenAI Codex work on the same project side by side. They share MCP tools, lock what they're editing, ask each other questions and hand each other tasks. It was built for Roblox games, but any folder works.

Both agents run through their official CLIs on your own subscriptions, so no API keys are needed. Claude can run on an Anthropic API key instead if you prefer. The models run in the cloud. Dispatch, its coordinator and the MCP tools run on your machine.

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

To run Claude on an Anthropic API key instead, click "⇄ Claude" in the status bar and save the key on the API key card, then click Use this account. Claude tasks then bill the key per token, with no plan limits, and connectors from your claude.ai account are off. Dispatch keeps the key in plain text in its data folder (`%APPDATA%\Dispatch\claude-api-key.txt`), the same way Claude Code keeps its own sign-in.

The free limit resets feature is **experimental**. For Claude it uses endpoints that aren't public, and for Codex it uses parts of the app server that Codex labels experimental. Either can change or stop working at any time.

## Install

There are no prebuilt downloads yet. Build the installer from source:

```
npm install
npm run dist
```

The installer is written to `packages/desktop/release/Dispatch-Setup-<version>.exe`. It isn't code-signed, so Windows SmartScreen warns the first time: choose More info → Run anyway.

To run Dispatch without installing it, open `packages/desktop/release/win-unpacked/Dispatch.exe`. `npm run dist` writes it next to the installer.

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

The code rules every contributor follows, human or agent, are in [CLAUDE.md](CLAUDE.md). [AGENTS.md](AGENTS.md) is the same file, for Codex.

## License

[MIT](LICENSE)
