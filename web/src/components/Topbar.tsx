import { useProjects } from "@/hooks/useProjects";
import { useAppStore } from "@/store";

export function Topbar() {
  const { data: projects = [], isLoading } = useProjects();
  const { selectedProjectId, setSelectedProject, openSlidePanel } = useAppStore();

  return (
    <header className="topbar">
      <div className="brand-block">
        <div className="brand-mark" />
        <div className="brand-copy">
          <h1>AgentBlade</h1>
          <span className="brand-sub">React</span>
        </div>
      </div>

      <nav className="topbar-center">
        {isLoading ? (
          <span className="hint">Загрузка проектов…</span>
        ) : (
          <div className="tabs">
            {projects.map((p) => (
              <button
                key={p.id}
                role="tab"
                aria-selected={p.id === selectedProjectId}
                className={`tab${p.id === selectedProjectId ? " active" : ""}`}
                onClick={() => setSelectedProject(p.id)}
              >
                {p.name}
              </button>
            ))}
          </div>
        )}
      </nav>

      <div className="topbar-actions">
        <a
          href={selectedProjectId ? `/rag-projects?projectId=${selectedProjectId}` : "/rag-projects"}
          style={{ fontSize: 12, padding: "4px 10px", textDecoration: "none" }}
          className="btn secondary"
        >
          RAG Projects
        </a>
        <a
          href={selectedProjectId ? `/prompt-logs?projectId=${selectedProjectId}` : "/prompt-logs"}
          style={{ fontSize: 12, padding: "4px 10px", textDecoration: "none" }}
          className="btn secondary"
        >
          Prompt Logs
        </a>
        <button
          className="btn secondary"
          style={{ fontSize: 12, padding: "4px 10px" }}
          disabled={!selectedProjectId}
          onClick={() => openSlidePanel("rag-sources")}
        >
          RAG Sources
        </button>
        <button
          className="btn secondary"
          style={{ fontSize: 12, padding: "4px 10px" }}
          disabled={!selectedProjectId}
          onClick={() => openSlidePanel("mcp-adapters")}
        >
          MCP Adapters
        </button>
        <button
          className="btn secondary"
          style={{ fontSize: 12, padding: "4px 10px" }}
          disabled={!selectedProjectId}
          onClick={() => openSlidePanel("mcp-servers")}
        >
          MCP Servers
        </button>
      </div>
    </header>
  );
}
