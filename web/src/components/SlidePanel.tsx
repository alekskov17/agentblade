import { useAppStore } from "@/store";
import { MemorySettingsSlide } from "@/components/slide/MemorySettingsSlide";
import { ProjectSettingsSlide } from "@/components/slide/ProjectSettingsSlide";
import { TaskDetailSlide } from "@/components/slide/TaskDetailSlide";
import { TaskStateDetailSlide } from "@/components/slide/TaskStateDetailSlide";
import { MessageDetailSlide } from "@/components/slide/MessageDetailSlide";
import { McpServersSlide } from "@/components/slide/McpServersSlide";
import { McpServerSettingsSlide } from "@/components/slide/McpServerSettingsSlide";
import { McpAdaptersSlide } from "@/components/slide/McpAdaptersSlide";
import { McpAdapterSettingsSlide } from "@/components/slide/McpAdapterSettingsSlide";
import { TaskWorkflowEditorSlide } from "@/components/slide/TaskWorkflowEditorSlide";
import { RagSourcesSlide } from "@/components/slide/RagSourcesSlide";
import { RagSourceDetailSlide } from "@/components/slide/RagSourceDetailSlide";
import { WorkspaceFileDetailSlide } from "@/components/slide/WorkspaceFileDetailSlide";
import { BranchMemorySlide } from "@/components/slide/BranchMemorySlide";
import { CreateProjectSlide } from "@/components/slide/CreateProjectSlide";

export function SlidePanel() {
  const { slidePanel, closeSlidePanel } = useAppStore();

  if (!slidePanel.open) return null;

  return (
    <>
      <div
        onClick={closeSlidePanel}
        style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", zIndex: 100 }}
      />
      <aside
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          bottom: 0,
          width: 460,
          background: "var(--bg, #141c26)",
          borderLeft: "1px solid var(--border)",
          zIndex: 101,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 16px",
            borderBottom: "1px solid var(--border)",
            flexShrink: 0,
          }}
        >
          <span style={{ fontWeight: 600, fontSize: 14 }}>
            {panelTitle(slidePanel.kind)}
          </span>
          <button
            onClick={closeSlidePanel}
            style={{ background: "none", border: "none", cursor: "pointer", color: "inherit", opacity: 0.6, fontSize: 18 }}
          >
            ✕
          </button>
        </div>

        <div style={{ flex: 1, overflowY: "auto" }}>
          <PanelContent kind={slidePanel.kind} payload={slidePanel.payload ?? {}} />
        </div>
      </aside>
    </>
  );
}

function panelTitle(kind: string | null): string {
  switch (kind) {
    case "memory-settings": return "Memory Settings";
    case "project-settings": return "Project Settings";
    case "mcp-servers": return "MCP Servers";
    case "mcp-server-settings": return "MCP Server Settings";
    case "mcp-adapters": return "MCP Adapters";
    case "mcp-adapter-settings": return "MCP Adapter Settings";
    case "user-profile-settings": return "User Profile";
    case "task-detail": return "Task Detail";
    case "task-state-detail": return "Task State Machine";
    case "message-detail": return "Message Detail";
    case "task-workflow-editor": return "Lifecycle Editor";
    case "rag-sources": return "RAG Sources";
    case "rag-source-detail": return "Source Detail";
    case "workspace-file-detail": return "Содержимое файла";
    case "branch-memory": return "Память ветки";
    case "create-project": return "Добавить проект";
    default: return kind ?? "Panel";
  }
}

function PanelContent({ kind, payload }: { kind: string | null; payload: Record<string, unknown> }) {
  switch (kind) {
    case "memory-settings": return <MemorySettingsSlide />;
    case "project-settings": return <ProjectSettingsSlide />;
    case "mcp-servers": return <McpServersSlide />;
    case "mcp-server-settings": return <McpServerSettingsSlide payload={payload} />;
    case "mcp-adapters": return <McpAdaptersSlide />;
    case "mcp-adapter-settings": return <McpAdapterSettingsSlide payload={payload} />;
    case "task-detail": return <TaskDetailSlide payload={payload} />;
    case "task-state-detail": return <TaskStateDetailSlide payload={payload} />;
    case "message-detail": return <MessageDetailSlide payload={payload} />;
    case "task-workflow-editor": return <TaskWorkflowEditorSlide payload={payload} />;
    case "rag-sources": return <RagSourcesSlide />;
    case "rag-source-detail": return <RagSourceDetailSlide payload={payload} />;
    case "workspace-file-detail": return <WorkspaceFileDetailSlide payload={payload} />;
    case "branch-memory": return <BranchMemorySlide payload={payload} />;
    case "create-project": return <CreateProjectSlide />;
    default:
      return (
        <div style={{ padding: 16 }} className="placeholder-card empty">
          <p style={{ fontSize: 13, opacity: 0.6 }}>«{kind}» — ещё не реализована.</p>
        </div>
      );
  }
}
