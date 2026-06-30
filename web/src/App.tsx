import { useEffect } from "react";
import { useProjects } from "@/hooks/useProjects";
import { useChats } from "@/hooks/useChats";
import { useBranches } from "@/hooks/useBranches";
import { useMessages } from "@/hooks/useMessages";
import { useRuns, hasActiveRun } from "@/hooks/useRuns";
import { useTasks } from "@/hooks/useTasks";
import { useWorkspaceTree } from "@/hooks/useWorkspaceTree";
import { useAppStore } from "@/store";
import type { Chat, Branch, WorkspaceTreeNode } from "@/types";
import "./app.css";

function TreeNode({ node }: { node: WorkspaceTreeNode }) {
  return (
    <div style={{ paddingLeft: node.type === "directory" ? 0 : 12 }}>
      <span style={{ opacity: 0.7, marginRight: 6 }}>
        {node.type === "directory" ? "📁" : "📄"}
      </span>
      {node.name}
      {node.children?.map((child) => (
        <TreeNode key={child.path} node={child} />
      ))}
    </div>
  );
}

export default function App() {
  const {
    selectedProjectId,
    selectedChatId,
    selectedBranchId,
    composerMode,
    setSelectedProject,
    setSelectedChat,
    setSelectedBranch,
  } = useAppStore();

  const { data: projects = [], isLoading: loadingProjects } = useProjects();
  const { data: chats = [] } = useChats(selectedProjectId);
  const { data: branches = [] } = useBranches(selectedChatId);
  const { data: messages = [] } = useMessages(selectedBranchId);
  const { data: runs = [] } = useRuns(selectedBranchId);
  const { data: tasks = [] } = useTasks(selectedBranchId);
  const { data: workspaceTree } = useWorkspaceTree(selectedProjectId);

  useEffect(() => {
    if (chats.length > 0 && !chats.find((c: Chat) => c.id === selectedChatId)) {
      setSelectedChat(chats[0].id);
    }
  }, [chats, selectedChatId, setSelectedChat]);

  useEffect(() => {
    if (branches.length > 0 && !branches.find((b: Branch) => b.id === selectedBranchId)) {
      setSelectedBranch(branches[0].id);
    }
  }, [branches, selectedBranchId, setSelectedBranch]);

  const activeRun = hasActiveRun(runs);
  const currentTask = tasks[0] || null;
  const selectedProject = projects.find((p) => p.id === selectedProjectId);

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
          {loadingProjects ? (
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
        <aside style={{ width: 220, borderRight: "1px solid var(--border)", padding: "12px 8px", overflowY: "auto" }}>
          <section>
            <div className="section-label" style={{ marginBottom: 6 }}>Чаты</div>
            {chats.map((chat: Chat) => (
              <button
                key={chat.id}
                className={`tab${chat.id === selectedChatId ? " active" : ""}`}
                style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 2 }}
                onClick={() => setSelectedChat(chat.id)}
              >
                {chat.title || "Без названия"}
              </button>
            ))}
            {chats.length === 0 && selectedProjectId && (
              <span className="hint">Нет чатов</span>
            )}
          </section>

          {branches.length > 0 && (
            <section style={{ marginTop: 16 }}>
              <div className="section-label" style={{ marginBottom: 6 }}>Ветки</div>
              {branches.map((branch: Branch) => (
                <button
                  key={branch.id}
                  className={`tab${branch.id === selectedBranchId ? " active" : ""}`}
                  style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 2 }}
                  onClick={() => setSelectedBranch(branch.id)}
                >
                  {branch.title || branch.name || "main"}
                </button>
              ))}
            </section>
          )}

          {workspaceTree?.items && workspaceTree.items.length > 0 && (
            <section style={{ marginTop: 16 }}>
              <div className="section-label" style={{ marginBottom: 6 }}>Файлы</div>
              <div style={{ fontSize: 12 }}>
                {workspaceTree.items.map((node) => (
                  <TreeNode key={node.path} node={node} />
                ))}
              </div>
            </section>
          )}
        </aside>

        <main className="main-area">
          {!selectedProjectId ? (
            <div className="placeholder-card empty">
              <p>Выбери проект из вкладок выше</p>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: "0 16px" }}>
              {(activeRun || composerMode !== "idle") && (
                <div className="placeholder-card" style={{ marginTop: 12, padding: "8px 12px" }}>
                  <span style={{ fontSize: 13 }}>
                    {activeRun ? "⚡ Агент работает..." : composerMode === "queued" ? "⏳ В очереди..." : ""}
                  </span>
                  {currentTask && (
                    <span style={{ marginLeft: 12, opacity: 0.7, fontSize: 12 }}>
                      Задача: {currentTask.stage}
                    </span>
                  )}
                </div>
              )}

              <div style={{ flex: 1, overflowY: "auto", paddingTop: 12 }}>
                {messages.length === 0 && selectedBranchId && (
                  <div className="placeholder-card empty">
                    <p>Нет сообщений. Начни разговор.</p>
                  </div>
                )}
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    style={{
                      marginBottom: 12,
                      padding: "10px 14px",
                      borderRadius: 8,
                      background: msg.role === "user" ? "var(--bg2, #1e2a38)" : "var(--bg, #141c26)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div style={{ fontSize: 11, opacity: 0.5, marginBottom: 4 }}>
                      {msg.role === "user" ? "Вы" : "Агент"}
                    </div>
                    <div style={{ whiteSpace: "pre-wrap", fontSize: 14 }}>{msg.contentText}</div>
                  </div>
                ))}
              </div>

              {!selectedBranchId && selectedProject && (
                <div className="placeholder-card" style={{ marginTop: 12 }}>
                  <h2>{selectedProject.name}</h2>
                  <div className="kv-grid" style={{ marginTop: 12 }}>
                    <div className="kv-row">
                      <div className="kv-label">Model</div>
                      <div className="kv-value">{selectedProject.defaultModel}</div>
                    </div>
                    <div className="kv-row">
                      <div className="kv-label">Slug</div>
                      <div className="kv-value">{selectedProject.slug}</div>
                    </div>
                  </div>
                  <p className="hint" style={{ marginTop: 12 }}>
                    Компоненты composer и slidePanel — Phase 3.
                  </p>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
