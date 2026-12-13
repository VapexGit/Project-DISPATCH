import { useEffect, useState } from "react";
import { type LimitReset, api } from "../api";
import details from "./AgentDetailsView.module.css";
import styles from "./LimitResets.module.css";

interface Outcome {
  readonly ok: boolean;
  readonly text: string;
}

function useByDate(iso: string): string {
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function ResetRow({ reset, busy, onUse }: { readonly reset: LimitReset; readonly busy: boolean; readonly onUse: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className={styles.reset} data-confirming={confirming}>
      <div className={styles.info}>
        <strong>
          {reset.title}
          {reset.left > 1 && ` · ${reset.left} left`}
        </strong>
        {reset.detail && <span>{reset.detail}</span>}
        <span className={styles.meta}>
          {reset.expiresAt ? `Use by ${useByDate(reset.expiresAt)}` : "No expiry"}
          {!reset.usableNow && " · not usable right now"}
        </span>
      </div>
      {confirming ? (
        <div className={styles.confirm}>
          <span>Use this reset now? It can't be undone.</span>
          <button type="button" className={styles.use} disabled={busy} onClick={onUse}>
            {busy ? "Using…" : "Use reset"}
          </button>
          <button type="button" className={styles.cancel} disabled={busy} onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button type="button" className={styles.use} disabled={busy || !reset.usableNow} onClick={() => setConfirming(true)}>
          Use
        </button>
      )}
    </div>
  );
}

export function LimitResets({ agent }: { readonly agent: string }) {
  return agent === "claude" ? <ClaudeReset /> : <BankedResets agent={agent} />;
}

function ClaudeReset() {
  const [error, setError] = useState<string | null>(null);
  const open = async (): Promise<void> => {
    setError(null);
    try {
      const { active } = (await api.status()).claudeAccount;
      if (active === "api") return setError("API keys have no plan limits to reset.");
      await api.signInClaudeAccount(active);
    } catch (cause) {
      setError(errorText(cause));
    }
  };
  return (
    <section className={details.section}>
      <h3>Limit resets</h3>
      <p className={styles.meta}>In Claude Code, enter <code>/limit-reset</code> to review and use available resets if your account supports them.</p>
      <button type="button" className={details.link} onClick={() => void open()}>Open Claude Code</button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function BankedResets({ agent }: { readonly agent: string }) {
  const [resets, setResets] = useState<readonly LimitReset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [using, setUsing] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    let open = true;
    setResets(null);
    setError(null);
    api.limitResets(agent).then(
      (result) => open && setResets(result.resets),
      (cause: unknown) => open && setError(errorText(cause)),
    );
    return () => {
      open = false;
    };
  }, [agent, revision]);

  const use = (id: string): void => {
    setUsing(id);
    setOutcome(null);
    api
      .useLimitReset(agent, id)
      .then(
        (result) => setOutcome({ ok: result.used, text: result.message }),
        (cause: unknown) => setOutcome({ ok: false, text: errorText(cause) }),
      )
      .finally(() => {
        setUsing(null);
        setRevision((current) => current + 1);
      });
  };

  return (
    <section className={details.section}>
      <h3>
        Limit resets
        <button type="button" className={details.link} disabled={using !== null} onClick={() => setRevision((current) => current + 1)}>
          Reload
        </button>
      </h3>
      {outcome && (
        <div className={details.note} data-tone={outcome.ok ? "ok" : "error"}>
          {outcome.text}
        </div>
      )}
      {error ? (
        <div className={details.note} data-tone="error">
          {error}
        </div>
      ) : resets === null ? (
        <p className={styles.empty}>Checking for resets…</p>
      ) : resets.length === 0 ? (
        <p className={styles.empty}>No resets available.</p>
      ) : (
        resets.map((reset) => <ResetRow key={reset.id} reset={reset} busy={using !== null} onUse={() => use(reset.id)} />)
      )}
    </section>
  );
}
