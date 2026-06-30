import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Project } from "@/types";
import { useAppStore } from "@/store";
import "./app.css";

export default function App() {
  const { selectedProjectId, setSelectedProject } = useAppStore();

  const { data: projects = [], isLoading } = useQuery({
    queryKey: ["projects"],
    queryFn: () =>
      api.get<{ items: Project[] } | Project[]>("/projects").then((r) =>
        Array.isArray(r) ? r : r.items,
      ),
    staleTime: 30_000,
  });

  const selected = projects.find((p) => p.id === selectedProjectId);

  return (
    <div className="app-shell">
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
      </header>

      <div className="workspace">
        <main className="main-area">
          {selected ? (
            <div className="placeholder-card">
              <h2>{selected.name}</h2>
              <p className="hint">Проект выбран. Компоненты чата и workspace будут добавлены в следующих фазах.</p>
              <div className="kv-grid" style={{ marginTop: 16 }}>
                <div className="kv-row"><div className="kv-label">Model</div><div className="kv-value">{selected.defaultModel}</div></div>
                <div className="kv-row"><div className="kv-label">Slug</div><div className="kv-value">{selected.slug}</div></div>
                <div className="kv-row"><div className="kv-label">Policy</div><div className="kv-value">{selected.policyMode}</div></div>
              </div>
            </div>
          ) : (
            <div className="placeholder-card empty">
              <p>Выбери проект из вкладок выше</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
