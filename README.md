# Dispatch

Dispatch is a Windows desktop workspace where Claude Code and OpenAI Codex work on the same project side by side. They share MCP tools, lock what they're editing, ask each other questions and hand each other tasks. It was built for Roblox games, but any folder works.

Both agents run through their official CLIs on your own subscriptions, so no API keys are needed. You can also use an Anthropic API key for Claude or an OpenAI API key for Codex. The models run in the cloud. Dispatch, its coordinator and the MCP tools run on your machine.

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
- [Claude Code](https://docs.anthropic.com/claude-code), with a Claude login or an Anthropic API key
- [Codex CLI](https://github.com/openai/codex), with a ChatGPT login or an OpenAI API key

## Safety

**Dispatch starts in approval mode.** Agents can read and edit project files. When an agent requests permission, choose Allow, Always allow or Deny in the session. You can remove saved approvals in Settings.

The switch at the end of any prompt bar lets you enable full access after a confirmation. This applies across projects and includes delegated agents. They can run commands, edit files outside the project and control the desktop without asking. The setting persists across restarts. Turning it off leaves existing full-access turns unrestricted until they end.

The coordinator only listens on `127.0.0.1` and refuses requests from other websites.

## Subscriptions

Dispatch drives the official CLIs on your own logins, so its use counts against your plans' limits. Anthropic's rules for using a Claude subscription from other apps have changed several times. Check the current terms before you rely on it.

To run Claude on an Anthropic API key instead, click "⇄ Claude" in the status bar and save the key on the API key card, then click Use this account. Claude tasks then bill the key per token, with no plan limits, and connectors from your claude.ai account are off. Dispatch keeps the key in plain text in its data folder (`%APPDATA%\Dispatch\claude-api-key.txt`), the same way Claude Code keeps its own sign-in.

For Codex, open **⇄ Codex** in the status bar, paste your OpenAI key in the **API key** card and click **Save key**, then **Use this account**. Windows protects the key for your user account. API usage is billed separately from ChatGPT. Choose Main or Second to switch back. Removing an active key selects Main. Running turns keep their original credentials.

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
