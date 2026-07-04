import { useAppStore } from "@/store";
import type { Project } from "@/types";

interface Props {
  project: Project;
}

export function SettingsPanel({ project }: Props) {
  const { openSlidePanel } = useAppStore();
  const ws = project.workspace ?? {};

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="mini-card">
        <div className="item-title">Agent Settings</div>
        <div className="kv-grid" style={{ marginTop: 8 }}>
          <div className="kv-row"><div className="kv-label">Model</div><div className="kv-value">{project.defaultModel}</div></div>
          <div className="kv-row"><div className="kv-label">Policy</div><div className="kv-value">{project.policyMode}</div></div>
          <div className="kv-row"><div className="kv-label">Context</div><div className="kv-value">{project.defaultContextStrategy}</div></div>
          <div className="kv-row"><div className="kv-label">Compression</div><div className="kv-value">{project.enableContextCompression ? "on" : "off"}</div></div>
          <div className="kv-row"><div className="kv-label">Msg limit</div><div className="kv-value">{project.defaultRecentMessagesLimit}</div></div>
        </div>
      </div>
      <div className="mini-card">
        <div className="item-title">Workspace Runtime</div>
        <div className="kv-grid" style={{ marginTop: 8 }}>
          <div className="kv-row"><div className="kv-label">Driver</div><div className="kv-value">{ws.storageDriver ?? "n/a"}</div></div>
          <div className="kv-row"><div className="kv-label">Runtime</div><div className="kv-value">{ws.runtimeProfile ?? "n/a"}</div></div>
          <div className="kv-row"><div className="kv-label">Status</div><div className="kv-value">{ws.status ?? "n/a"}</div></div>
        </div>
      </div>
      <button className="btn" onClick={() => openSlidePanel("project-settings")}>
        Open Project Settings
      </button>
    </div>
  );
}
