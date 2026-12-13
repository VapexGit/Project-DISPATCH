import { useWindowKey } from "../keyboard";
import { type FormEvent, useCallback, useState } from "react";
import { type Project, api } from "../api";
import { confirmProject } from "../startup";
import { desktop } from "../desktop";
import { ago } from "../format";
import { LoadError } from "./LoadError";
import { useNow, useRetryableLoad } from "../hooks";
import { FolderIcon } from "./icons";
import styles from "./WelcomeScreen.module.css";

interface WelcomeScreenProps {
  readonly onOpened: () => void;
  readonly startError?: string | null;
}

const shortcutCount = 6;

function parentOf(path: string): string {
  const separator = path.includes("\\") ? "\\" : "/";
  return path.split(/[\\/]/).slice(0, -1).join(separator);
}

export function WelcomeScreen({ onOpened, startError = null }: WelcomeScreenProps) {
  const now = useNow(30_000);
  const [recent, setRecent] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(startError);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newParent, setNewParent] = useState("");
  const [typedPath, setTypedPath] = useState("");

  const acceptProjects = useCallback((projects: Project[]) => {
    setRecent(projects);
    setNewParent((current) => current || (projects[0] ? parentOf(projects[0].path) : ""));
  }, []);
  const recentRetry = useRetryableLoad(api.projects, acceptProjects, "recent");

  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      try {
        await action();
        onOpened();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        setBusy(false);
      }
    },
    [onOpened],
  );

  const open = useCallback((path: string) => {
    if (confirmProject(path)) void run(() => api.openProject(path));
  }, [run]);

  useWindowKey((event) => {
    if (event.target instanceof HTMLInputElement) return;
    const index = Number(event.key) - 1;
    const project = recent[index];
    if (project && index < shortcutCount) open(project.path);
  });

  const browse = async (): Promise<void> => {
    const folder = await desktop?.chooseFolder("Open a project folder");
    if (folder) open(folder);
  };

  const chooseParent = async (): Promise<void> => {
    const folder = await desktop?.chooseFolder("Choose where to create the project");
    if (folder) setNewParent(folder);
  };

  const create = (event: FormEvent): void => {
    event.preventDefault();
    if (!confirmProject(`${newParent}/${newName.trim()}`)) return;
    void run(() => api.createProject(newParent, newName));
  };

  const openTyped = (event: FormEvent): void => {
    event.preventDefault();
    if (typedPath.trim()) open(typedPath.trim());
  };

  const forget = (path: string): void => {
    api.forgetProject(path).then(setRecent, (cause: unknown) => setError(String(cause)));
  };

  const [latest, ...older] = recent;

  return (
    <div className={styles.screen}>
      <div className={styles.inner}>
        <header className={styles.hero}>
          <h1>Dispatch</h1>
          <p>Claude and Codex, working the same project side by side.</p>
        </header>

        <div className={styles.grid}>
          <section className={styles.start}>
            <h2>Start</h2>
            {desktop && (
              <button type="button" className={`${styles.action} ${styles.openFolder}`} onClick={() => void browse()} disabled={busy}>
                <FolderIcon />
                <span>
                  <strong>Open project folder…</strong>
                  <small>Choose an existing folder on your computer</small>
                </span>
              </button>
            )}
            <button type="button" className={styles.action} onClick={() => setCreating(!creating)} disabled={busy} aria-expanded={creating}>
              <span className={styles.glyph}>＋</span>
              <span>
                <strong>New project…</strong>
                <small>Create an empty folder and open it</small>
              </span>
            </button>

            {creating && (
              <form className={styles.form} onSubmit={create}>
                <label>
                  <span>Name</span>
                  <input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="MyNewGame" autoFocus />
                </label>
                <label>
                  <span>Location</span>
                  <div className={styles.inline}>
                    <input value={newParent} onChange={(event) => setNewParent(event.target.value)} placeholder="C:\Users\you\Projects" />
                    {desktop && (
                      <button type="button" onClick={() => void chooseParent()}>
                        Browse
                      </button>
                    )}
                  </div>
                </label>
                <button type="submit" className={styles.primary} disabled={busy || !newName.trim() || !newParent.trim()}>
                  Create and open
                </button>
              </form>
            )}

            <form className={styles.form} onSubmit={openTyped}>
              <label>
                <span>Open by path</span>
                <div className={styles.inline}>
                  <input value={typedPath} onChange={(event) => setTypedPath(event.target.value)} placeholder="Paste a folder path" />
                  <button type="submit" disabled={busy || !typedPath.trim()}>
                    Open
                  </button>
                </div>
              </label>
            </form>

            {error && <p className={styles.error}>{error}</p>}
          </section>

          <section className={styles.recent}>
            <h2>{latest || recentRetry ? "Recent" : "Accounts"}</h2>
            <LoadError label="recent projects" retry={recentRetry} />
            {!recentRetry && !latest && (
              <p className={styles.muted}>
                No recent projects yet. After you open a project, click <strong>⇄ Claude</strong> or <strong>⇄ Codex</strong> in the bottom bar to sign in or add a
                second account. You can also save an Anthropic key under Claude or an OpenAI key under Codex.
              </p>
            )}
            {latest && (
              <button type="button" className={styles.continue} onClick={() => open(latest.path)} disabled={busy}>
                <small>Continue where you left off · 1</small>
                <strong>{latest.name}</strong>
                <span>{latest.path}</span>
                <em>opened {ago(latest.lastOpenedAt, now)}</em>
              </button>
            )}
            <ul className={styles.list}>
              {older.map((project, index) => (
                <li key={project.path}>
                  <button type="button" className={styles.item} onClick={() => open(project.path)} disabled={busy}>
                    {index + 2 <= shortcutCount && <kbd>{index + 2}</kbd>}
                    <strong>{project.name}</strong>
                    <span>{project.path}</span>
                    <em>{ago(project.lastOpenedAt, now)}</em>
                  </button>
                  <button type="button" className={styles.forget} title="Remove from recent" onClick={() => forget(project.path)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
