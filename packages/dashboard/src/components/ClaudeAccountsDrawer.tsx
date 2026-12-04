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
const apiKeyNote =
  "Billed per token to the key's Claude Console organization, with no plan limits or limit resets. Connectors from your claude.ai account are off while it's in use.";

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

interface ApiKeyFormProps {
  readonly onSave: (key: string) => void;
}

function ApiKeyForm({ onSave }: ApiKeyFormProps) {
  const [key, setKey] = useState("");
  const trimmed = key.trim();

  return (
    <form
      className={styles.keyForm}
      onSubmit={(event) => {
        event.preventDefault();
        onSave(trimmed);
      }}
    >
      <input
        className={styles.keyInput}
        type="password"
        value={key}
        placeholder="sk-ant-…"
        aria-label="Anthropic API key"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => setKey(event.target.value)}
      />
      <button type="submit" className={styles.use} disabled={trimmed === ""}>
        Save key
      </button>
    </form>
  );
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
  const [replacingKey, setReplacingKey] = useState(false);
  const usage = useUsage(account, revision);
  const isApiKey = account.id === "api";
  const ready = isApiKey ? account.keyHint !== null : account.email !== null;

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
            disabled={!ready}
            title={ready ? undefined : isApiKey ? "Save an API key first" : "Sign in to this account first"}
            onClick={() => run(() => api.useClaudeAccount(account.id))}
          >
            Use this account
          </button>
        )}
      </div>
      {isApiKey ? (
        <div className={styles.meta}>
          <span className={styles.email}>{account.keyHint ? `API key ${account.keyHint}` : "No key saved"}</span>
          {account.keyHint !== null && (
            <>
              <button type="button" className={styles.link} onClick={() => setReplacingKey((current) => !current)}>
                {replacingKey ? "Cancel" : "Replace key"}
              </button>
              <button type="button" className={styles.link} onClick={() => run(() => api.removeClaudeApiKey())}>
                Remove key
              </button>
            </>
          )}
        </div>
      ) : (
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
      )}
      {isApiKey && (account.keyHint === null || replacingKey) && (
        <ApiKeyForm
          onSave={(key) =>
            run(async () => {
              await api.saveClaudeApiKey(key);
              setReplacingKey(false);
            })
          }
        />
      )}
      {note && (
        <p className={styles.note}>
          {note}
          <button type="button" className={styles.link} onClick={onChanged}>
            Refresh
          </button>
        </p>
      )}
      <pre className={styles.report}>{isApiKey ? apiKeyNote : usage}</pre>
    </section>
  );
}

export function ClaudeAccountsDrawer({ accounts, onChanged, onClose }: ClaudeAccountsDrawerProps) {
  return (
    <Drawer eyebrow="Accounts" title="Claude" agent="claude" onClose={onClose}>
      <p className={styles.hint}>New Claude tasks use the account in use. All accounts share chats, settings, skills and MCP servers.</p>
      {accounts.accounts.map((account) => (
        <AccountCard key={account.id} account={account} active={account.id === accounts.active} onChanged={onChanged} />
      ))}
    </Drawer>
  );
}
