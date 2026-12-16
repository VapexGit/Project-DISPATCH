# Dispatch

Dispatch is a Windows desktop workspace where Claude Code and OpenAI Codex work on the same project side by side. They share MCP tools, lock what they're editing, ask each other questions and hand each other tasks. It was built for Roblox games, but any folder works.

Both agents run through their official CLIs on your own subscriptions, so no API keys are needed. You can also use an Anthropic API key for Claude or an OpenAI API key for Codex. The models run in the cloud. Dispatch, its coordinator and the MCP tools run on your machine.

## What it does

- **One window, two agents.** Every Claude and Codex session is listed live, with transcripts that look like each CLI, subagents and workflows included.
- **Delegation.** Either agent can hand the other a task, follow it up or cancel it, and get its result.
- **Shared tools.** Both agents use the same coordinator over MCP: file, Studio and browser locks, questions to you, desktop notifications, and screenshot, mouse and keyboard tools.
- **Per-chat model and effort.** Each chat keeps the model it was started with, and Default names the model it actually runs.
- **An editor beside the chat.** It has a file explorer that marks files each agent changed, and a chat that sees the open file and the selection.
- **Plan limits.** Context and weekly limits show when they matter, and you can redeem available resets.

## Requirements

- Windows 10 or 11
- [Node.js](https://nodejs.org) 22.13 or later
- [Claude Code](https://docs.anthropic.com/claude-code), with a Claude login or an Anthropic API key
- [Codex CLI](https://github.com/openai/codex), with a ChatGPT login or an OpenAI API key
- Optional, for the mic button: [Whisper Local](https://github.com/drajb/whisper-local), running its local server with `whisper-local --serve`. Speech is transcribed on your machine.

If Claude Code or Codex is missing, Dispatch shows an Install button for it. If Node.js is missing too, it installs Node.js first through winget, and Windows asks for permission.

## Safety

Choose a project folder and confirm that you trust it. Dispatch remembers the answer, so the same folder opens without asking again until you remove it from the recent list or a different folder replaces it. Opening a file from Explorer grants agents access to its entire containing folder once you confirm. After a restart, queued work waits until you open that project again.

**Dispatch starts in approval mode.** Agents can read and edit project files. When an agent requests permission, choose Allow, Always allow or Deny in the session. You can remove saved approvals in Settings.

The switch at the end of any prompt bar lets you enable full access after a confirmation. This applies across projects and includes delegated agents. They can run commands, edit files outside the project and use external tools without asking. Each built-in desktop action still requires your one-time approval. The setting persists across restarts. Turning it off leaves existing full-access turns unrestricted until they end.

Use the red square in the activity bar to stop all running and queued tasks, including delegated work across projects. The coordinator authenticates dashboard and agent requests on `127.0.0.1`.

## Subscriptions

Dispatch drives the official CLIs on your own logins, so its use counts against your plans' limits. Anthropic's rules for using a Claude subscription from other apps have changed several times. Check the current terms before you rely on it.

To run Claude on an Anthropic API key instead, click "⇄ Claude" in the status bar and save the key on the API key card, then click Use this account. Claude tasks then bill the key per token, with no plan limits, and connectors from your claude.ai account are off. Windows protects the saved key for your user account. Use Remove key to delete it.

For Codex, open **⇄ Codex** in the status bar, paste your OpenAI key in the **API key** card and click **Save key**, then **Use this account**. Windows protects the key for your user account. API usage is billed separately from ChatGPT. Choose Main or Second to switch back. Removing an active key selects Main. Running turns keep their original credentials.

Codex lets you redeem a banked reset after confirmation. For Claude, select Open Claude Code and run `/limit-reset` if available.

## Local data and privacy

Dispatch stores conversations, tool output, notes, uploaded files, screenshots, settings and logs under `%APPDATA%\Dispatch`. It sends prompts, selected context, attachments and tool results to the selected providers and configured tools. Claude also receives up to 4,000 characters of a new session's prompt for automatic titles, including Codex sessions. Review logs and transcripts before sharing. They may contain private data.

To clear local history, quit Dispatch and back up anything you need. Remove `coordinator.db` and its matching WAL and SHM files for conversation history. Remove `images` and `attachments` for uploads. Removing the entire Dispatch data folder also resets preferences, notes, approvals and saved keys. Project folders, provider CLI profiles, generated images outside Dispatch and provider-side history are separate.

## Install

> [!NOTE]
> The installer isn't code-signed, so Windows SmartScreen shows "Windows protected your PC" the first time you run it. This is expected. Choose **More info**, then **Run anyway**.

Download `Dispatch-Setup-<version>.exe` from the latest release on the [Releases page](https://github.com/VapexGit/Project-DISPATCH/releases/latest) and run it.

To build the installer from source instead:

```
npm install
npm run dist
```

The installer is written to `packages/desktop/release/Dispatch-Setup-<version>.exe`.

To run Dispatch without installing it, open `packages/desktop/release/win-unpacked/Dispatch.exe`. `npm run dist` writes it next to the installer.

## Run from source

```
npm install
npm start
```

`npm start` builds everything and opens the desktop app. `npm run serve` runs only the coordinator, at http://127.0.0.1:4100. Use the local login printed in the terminal.

## Development

```
npm run typecheck
npm test
```

## License

[MIT](LICENSE)
