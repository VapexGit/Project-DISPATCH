import { useEffect, useState } from "react";
import { type ClaudeAccounts, api } from "../api";
import { Drawer } from "./Drawer";
import styles from "./ClaudeAccountsDrawer.module.css";

type ClaudeAccount = ClaudeAccounts["accounts"][number];

interface ClaudeAccountsDrawerProps {
  readonly accounts: ClaudeAccounts;
  readonly onChanged: () => void;
  readonly onClose: () => void;
}

const signInNote = "A terminal opened with Claude for this account. Sign in there (type /login if it doesn't ask), close it, then press Refresh.";

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function useUsage(account: ClaudeAccount, revision: number): string {
  const [report, setReport] = useState("Loading usage…");

  useEffect(() => {
    if (account.email === null) {
      setReport("Sign in to see this account's usage.");
      return;
    }
    let open = true;
    setReport("Loading usage…");
    api.claudeAccountUsage(account.id).then(
      (usage) => open && setReport(usage.report),
      (cause: unknown) => open && setReport(errorText(cause)),
    );
    return () => {
      open = false;
    };
  }, [account.id, account.email, revision]);

  return report;
}

interface AccountCardProps {
  readonly account: ClaudeAccount;
  readonly active: boolean;
  readonly onChanged: () => void;
}

function AccountCard({ account, active, onChanged }: AccountCardProps) {
  const [name, setName] = useState(account.name);
  const [note, setNote] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const usage = useUsage(account, revision);

  useEffect(() => setName(account.name), [account.name]);

  const run = (action: () => Promise<unknown>, done: string | null = null): void => {
    action().then(
      () => {
        setNote(done);
        onChanged();
      },
      (cause: unknown) => setNote(errorText(cause)),
    );
  };

  const saveName = (): void => {
    const trimmed = name.trim();
    if (trimmed === "" || trimmed === account.name) setName(account.name);
    else run(() => api.renameClaudeAccount(account.id, trimmed));
  };

  return (
    <section className={styles.card} data-active={active}>
      <div className={styles.head}>
        <input
          className={styles.name}
          value={name}
          maxLength={40}
          aria-label="Account name"
          onChange={(event) => setName(event.target.value)}
          onBlur={saveName}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        />
        {active ? (
          <span className={styles.badge}>In use</span>
        ) : (
          <button
            type="button"
            className={styles.use}
            disabled={account.email === null}
            title={account.email === null ? "Sign in to this account first" : undefined}
            onClick={() => run(() => api.useClaudeAccount(account.id))}
          >
            Use this account
          </button>
        )}
      </div>
      <div className={styles.meta}>
        <span className={styles.email}>{account.email ?? "Not signed in"}</span>
        <button type="button" className={styles.link} onClick={() => run(() => api.signInClaudeAccount(account.id), signInNote)}>
          {account.email === null ? "Sign in" : "Sign in again"}
        </button>
        {account.email !== null && (
          <button type="button" className={styles.link} onClick={() => setRevision((current) => current + 1)}>
            Reload usage
          </button>
        )}
      </div>
      {note && (
        <p className={styles.note}>
          {note}
          <button type="button" className={styles.link} onClick={onChanged}>
            Refresh
          </button>
        </p>
      )}
      <pre className={styles.report}>{usage}</pre>
    </section>
  );
}

export function ClaudeAccountsDrawer({ accounts, onChanged, onClose }: ClaudeAccountsDrawerProps) {
  return (
    <Drawer eyebrow="Accounts" title="Claude" agent="claude" onClose={onClose}>
      <p className={styles.hint}>New Claude tasks use the account in use. Chats, settings, skills and MCP servers are shared between both.</p>
      {accounts.accounts.map((account) => (
        <AccountCard key={account.id} account={account} active={account.id === accounts.active} onChanged={onChanged} />
      ))}
    </Drawer>
  );
}
