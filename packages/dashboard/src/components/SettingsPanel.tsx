import type { ReactNode } from "react";
import { type Settings, type ThemeId, themeLabels } from "../settings";
import { AgentNotes } from "./AgentNotes";
import { AlwaysAllowed } from "./AlwaysAllowed";
import { Drawer } from "./Drawer";
import styles from "./SettingsPanel.module.css";

interface SettingsPanelProps {
  readonly settings: Settings;
  readonly onChange: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  readonly onReset: () => void;
  readonly onClose: () => void;
}

interface SegmentedProps<T extends string> {
  readonly value: T;
  readonly options: readonly (readonly [T, string])[];
  readonly onChange: (value: T) => void;
}

function Segmented<T extends string>({ value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className={styles.segmented}>
      {options.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>{title}</h3>
      {children}
    </section>
  );
}

const themeIds = Object.keys(themeLabels) as ThemeId[];

export function SettingsPanel({ settings, onChange, onReset, onClose }: SettingsPanelProps) {
  return (
    <Drawer title="Settings" eyebrow="Interface" onClose={onClose}>
      <Section title="Theme">
        <div className={styles.themes}>
          {themeIds.map((id) => (
            <button
              key={id}
              type="button"
              className={styles.theme}
              aria-pressed={settings.theme === id}
              onClick={() => onChange("theme", id)}
            >
              <span className={styles.swatch} data-theme={id}>
                <span className={styles.swatchTitle}>Aa</span>
                <span className={styles.swatchBars}>
                  <i data-agent="claude" />
                  <i data-agent="codex" />
                  <i />
                </span>
              </span>
              <span className={styles.themeLabel}>{themeLabels[id]}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Overview layout">
        <Segmented
          value={settings.overviewLayout}
          options={[
            ["columns", "Side by side"],
            ["stacked", "Stacked"],
          ]}
          onChange={(value) => onChange("overviewLayout", value)}
        />
      </Section>

      <Section title="Density">
        <Segmented
          value={settings.density}
          options={[
            ["comfortable", "Comfortable"],
            ["compact", "Compact"],
          ]}
          onChange={(value) => onChange("density", value)}
        />
      </Section>

      <Section title={`Text size · ${Math.round(settings.textScale * 100)}%`}>
        <input
          className={styles.range}
          type="range"
          min={0.8}
          max={1.4}
          step={0.05}
          value={settings.textScale}
          onChange={(event) => onChange("textScale", Number(event.target.value))}
          aria-label="Text size"
        />
      </Section>

      <Section title="Panels">
        <label className={styles.toggle}>
          <input type="checkbox" checked={settings.sidebarOpen} onChange={(event) => onChange("sidebarOpen", event.target.checked)} />
          <span>Sidebar (Ctrl+B)</span>
        </label>
        <label className={styles.toggle}>
          <input type="checkbox" checked={settings.panelOpen} onChange={(event) => onChange("panelOpen", event.target.checked)} />
          <span>Activity panel (Ctrl+J)</span>
        </label>
        <p className={styles.note}>Drag the edges of the sidebar and the activity panel to resize them.</p>
      </Section>

      <Section title="Agent notes">
        <AgentNotes />
      </Section>

      <Section title="Always allowed">
        <AlwaysAllowed />
      </Section>

      <button type="button" className={styles.reset} onClick={onReset}>
        Reset to defaults
      </button>
    </Drawer>
  );
}
