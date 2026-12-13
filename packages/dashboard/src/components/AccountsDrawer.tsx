import { useEffect, useState } from "react";
import { type ClaudeAccounts, type CodexAccounts, api } from "../api";
import { Drawer } from "./Drawer";
import styles from "./AccountsDrawer.module.css";

type ClaudeAccount = ClaudeAccounts["accounts"][number];

interface AccountsDrawerProps {
  readonly agent: "claude" | "codex";
  readonly accounts: ClaudeAccounts | CodexAccounts;
  readonly onChanged: () => void;
  readonly onClose: () => void;
}

const codexSignInNote = "Finish signing in to Codex in the terminal, then press Refresh.";
const signInNote = "A terminal opened with Claude for this account. Sign in there (type /login if it doesn't ask), close it, then press Refresh.";
const codexKeyNote = "OpenAI bills API usage separately from your ChatGPT plan. Windows protects this key for your user account.";
const apiKeyNote =
  "Billed per token to the key's Claude Console organization, with no plan limits. Windows protects the saved key for your user account. Connectors from your claude.ai account are off while it's in use.";

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function useUsage(account: ClaudeAccount, revision: number, codex: boolean): string {
  const [report, setReport] = useState("Loading usage…");

  useEffect(() => {
    if (account.email === null) {
      setReport("Sign in to see this account's usage.");
      return;
    }
    let open = true;
    setReport("Loading usage…");
    const usage = codex && account.id !== "api" ? api.codexAccountUsage(account.id) : api.claudeAccountUsage(account.id);
    usage.then(
      (usage) => open && setReport(usage.report),
      (cause: unknown) => open && setReport(errorText(cause)),
    );
    return () => {
      open = false;
    };
  }, [account.id, account.email, revision, codex]);

  return report;
}

interface ApiKeyFormProps {
  readonly codex: boolean;
  readonly onSave: (key: string) => void;
}

function ApiKeyForm({ codex, onSave }: ApiKeyFormProps) {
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
        placeholder={codex ? "sk-proj-…" : "sk-ant-…"}
        aria-label={codex ? "OpenAI API key" : "Anthropic API key"}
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
  readonly codex: boolean;
  readonly active: boolean;
  readonly onChanged: () => void;
}

function AccountCard({ account, active, onChanged, codex }: AccountCardProps) {
  const { id } = account;
  const [identity, setIdentity] = useState<string | null>();
  const [check, setCheck] = useState(0);
  const email = codex ? identity : account.email;
  const [name, setName] = useState(account.name);
  const [note, setNote] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [replacingKey, setReplacingKey] = useState(false);
  useEffect(() => {
    if (!codex || id === "api") return;
    let open = true;
    setIdentity(undefined);
    api.codexAccountIdentity(id).then(
      (result) => {
        if (open) setIdentity(result.email);
      },
      (cause: unknown) => {
        if (!open) return;
        setIdentity(null);
        setNote(errorText(cause));
      },
    );
    return () => {
      open = false;
    };
  }, [codex, id, check]);

  const usage = useUsage({ ...account, email: email ?? null }, revision, codex);
  const isApiKey = account.id === "api";
  const ready = isApiKey ? account.keyHint !== null : Boolean(email);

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

  const signIn = (): void => {
    if (codex && id !== "api") run(() => api.signInCodexAccount(id), codexSignInNote);
    else run(() => api.signInClaudeAccount(id), signInNote);
  };

  const refresh = (): void => {
    setNote(null);
    setCheck((current) => current + 1);
    onChanged();
  };

  const saveName = (): void => {
    const trimmed = name.trim();
    if (trimmed === "" || trimmed === account.name) setName(account.name);
    else run(() => codex ? api.renameCodexAccount(id, trimmed) : api.renameClaudeAccount(id, trimmed));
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
            onClick={() => run(() => codex ? api.useCodexAccount(id) : api.useClaudeAccount(id))}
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
              <button type="button" className={styles.link} onClick={() => run(() => codex ? api.removeCodexApiKey() : api.removeClaudeApiKey())}>
                Remove key
              </button>
            </>
          )}
        </div>
      ) : (
        <div className={styles.meta}>
          <span className={styles.email}>{email === undefined ? "Checking account…" : email ?? "Not signed in"}</span>
          <button type="button" className={styles.link} disabled={email === undefined} onClick={signIn}>
            {email ? "Sign in again" : "Sign in"}
          </button>
          {email && (
            <button type="button" className={styles.link} onClick={() => setRevision((current) => current + 1)}>
              Reload usage
            </button>
          )}
        </div>
      )}
      {isApiKey && (account.keyHint === null || replacingKey) && (
        <ApiKeyForm
          codex={codex}
          onSave={(key) =>
            run(async () => {
              await (codex ? api.saveCodexApiKey(key) : api.saveClaudeApiKey(key));
              setReplacingKey(false);
            })
          }
        />
      )}
      {note && (
        <p className={styles.note}>
          {note}
          <button type="button" className={styles.link} onClick={refresh}>
            Refresh
          </button>
        </p>
      )}
      <pre className={styles.report}>{isApiKey ? (codex ? codexKeyNote : apiKeyNote) : email === undefined ? "Loading usage…" : usage}</pre>
    </section>
  );
}

export function AccountsDrawer({ agent, accounts, onChanged, onClose }: AccountsDrawerProps) {
  const codex = agent === "codex";
  return (
    <Drawer eyebrow="Accounts" title={codex ? "Codex" : "Claude"} agent={agent} onClose={onClose}>
      <p className={styles.hint}>
        {codex
          ? "New Codex turns use the selected account. All accounts share chats, skills and generated images."
          : "New Claude tasks use the account in use. All accounts share chats, settings, skills and MCP servers."}
      </p>
      {accounts.accounts.map((account) => (
        <AccountCard
          key={account.id}
          codex={codex}
          account={account}
          active={account.id === accounts.active}
          onChanged={onChanged}
        />
      ))}
    </Drawer>
  );
}
