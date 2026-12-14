import type { AgentUpdate } from "../hooks";
import views from "./EditorViews.module.css";

const productNames: Readonly<Record<string, string>> = { claude: "Claude Code", codex: "Codex" };

interface InstallBannerProps {
  readonly missing: readonly string[];
  readonly updates: Readonly<Record<string, AgentUpdate>>;
  readonly onInstall: (agent: string) => void;
}

export function productName(agent: string): string {
  return productNames[agent] ?? agent;
}

export function InstallBanner({ missing, updates, onInstall }: InstallBannerProps) {
  return missing.map((agent) => {
    const name = productName(agent);
    const update = updates[agent];
    if (update?.state === "updating") {
      return (
        <div key={agent} role="status" className={views.banner} data-tone="agent">
          Installing {name}… this can take a few minutes. If Node.js is missing, Windows asks to install it first.
        </div>
      );
    }
    return (
      <div key={agent} role="status" className={views.banner} data-tone={update?.state === "failed" ? "error" : "agent"}>
        {update?.state === "failed" ? `Couldn't install ${name}: ${update.message}` : `${name} isn't installed on this computer, so it can't run tasks.`}
        <button type="button" className={views.inlineAction} onClick={() => onInstall(agent)}>
          {update?.state === "failed" ? "Try again" : `Install ${name}`}
        </button>
      </div>
    );
  });
}
