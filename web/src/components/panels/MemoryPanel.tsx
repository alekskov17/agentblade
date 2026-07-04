import { useAppStore } from "@/store";
import type { Project } from "@/types";

interface Props {
  project: Project;
}

export function MemoryPanel({ project }: Props) {
  const { openSlidePanel } = useAppStore();
  const memory = project.projectMemory ?? {};
  const decisionsCount = Array.isArray(memory.projectDecisionsJson) ? memory.projectDecisionsJson.length : 0;
  const knowledgeCount = Array.isArray(memory.knowledgeJson) ? memory.knowledgeJson.length : 0;
  const prefCount = memory.preferencesJson ? Object.keys(memory.preferencesJson).length : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="mini-card">
        <div className="item-title">Memory Snapshot</div>
        <div className="kv-grid" style={{ marginTop: 8 }}>
          <div className="kv-row"><div className="kv-label">Version</div><div className="kv-value">{memory.version ?? 0}</div></div>
          <div className="kv-row"><div className="kv-label">Preferences</div><div className="kv-value">{prefCount}</div></div>
          <div className="kv-row"><div className="kv-label">Decisions</div><div className="kv-value">{decisionsCount}</div></div>
          <div className="kv-row"><div className="kv-label">Knowledge</div><div className="kv-value">{knowledgeCount}</div></div>
        </div>
      </div>
      <button className="btn" onClick={() => openSlidePanel("memory-settings")}>
        Open Memory Settings
      </button>
    </div>
  );
}
