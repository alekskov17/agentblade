import { useEffect, useRef, useState } from "react";
import { useChats, useCreateChat, useDeleteChat } from "@/hooks/useChats";
import { useBranches, useCreateBranch, useDeleteBranch } from "@/hooks/useBranches";
import { ConfirmModal } from "@/components/ConfirmModal";
import { useWorkspaceTree } from "@/hooks/useWorkspaceTree";
import { useProjects } from "@/hooks/useProjects";
import { useAppStore } from "@/store";
import { WorkspaceTree } from "@/components/WorkspaceTree";
import { SidebarViewSwitcher } from "@/components/SidebarViewSwitcher";
import { MemoryPanel } from "@/components/panels/MemoryPanel";
import { SettingsPanel } from "@/components/panels/SettingsPanel";
import { TasksPanel } from "@/components/panels/TasksPanel";
import { ProfilesPanel } from "@/components/panels/ProfilesPanel";
import { LifecyclePanel } from "@/components/panels/LifecyclePanel";
import type { Chat, Branch } from "@/types";

// ── Branches sub-list for a single chat ─────────────────────────────────────

function BranchList({ chatId }: { chatId: string }) {
  const { selectedBranchId, setSelectedBranch, openSlidePanel } = useAppStore();
  const { data: branches = [] } = useBranches(chatId);
  const { mutateAsync: createBranch, isPending: creating } = useCreateBranch();
  const { mutateAsync: deleteBranch } = useDeleteBranch();

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (showForm) inputRef.current?.focus();
  }, [showForm]);

  async function handleCreate() {
    const t = title.trim();
    if (!t) return;
    await createBranch(t);
    setTitle("");
    setShowForm(false);
  }

  return (
    <div style={{ paddingLeft: 10, marginTop: 2 }}>
      {branches.map((b: Branch) => (
        <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 2, marginBottom: 1 }}>
          <button
            className={`tab${b.id === selectedBranchId ? " active" : ""}`}
            style={{ flex: 1, textAlign: "left", fontSize: 11, padding: "2px 6px",
              minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            onClick={() => setSelectedBranch(b.id)}
          >
            ⎇ {b.title || b.name || "main"}
          </button>
          <button
            style={{ flexShrink: 0, background: "none", border: "none", cursor: "pointer",
              color: "var(--muted, #6b7280)", fontSize: 11, padding: "1px 3px", opacity: 0.5 }}
            title="Память ветки"
            onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
            onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.5")}
            onClick={() => openSlidePanel("branch-memory", { branchId: b.id })}
          >
            ≡
          </button>
          <button
            style={{ flexShrink: 0, background: "none", border: "none", cursor: "pointer",
              color: "var(--muted, #6b7280)", fontSize: 11, padding: "1px 3px", opacity: 0.5 }}
            title="Удалить ветку"
            onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
            onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.5")}
            onClick={() => setDeleteTarget({ id: b.id, name: b.title || b.name || "main" })}
          >
            ✕
          </button>
        </div>
      ))}

      {showForm ? (
        <div style={{ display: "flex", gap: 3, marginTop: 3 }}>
          <input
            ref={inputRef}
            className="input"
            style={{ flex: 1, fontSize: 11, padding: "2px 6px" }}
            placeholder="Название ветки"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") handleCreate(); if (e.key === "Escape") setShowForm(false); }}
          />
          <button className="btn" style={{ fontSize: 10, padding: "2px 6px" }}
            disabled={creating || !title.trim()} onClick={handleCreate}>
            {creating ? "…" : "✓"}
          </button>
          <button className="btn secondary" style={{ fontSize: 10, padding: "2px 6px" }}
            onClick={() => setShowForm(false)}>✕</button>
        </div>
      ) : (
        <button
          style={{ background: "none", border: "none", cursor: "pointer", fontSize: 11,
            color: "var(--muted, #6b7280)", padding: "1px 0", opacity: 0.6 }}
          onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
          onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.6")}
          onClick={() => setShowForm(true)}
        >
          + ветка
        </button>
      )}

      {deleteTarget && (
        <ConfirmModal
          title="Удалить ветку"
          message={`Удалить ветку "${deleteTarget.name}"?`}
          confirmLabel="Удалить"
          onConfirm={async () => { await deleteBranch(deleteTarget.id); setDeleteTarget(null); }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}

// ── Main Sidebar ─────────────────────────────────────────────────────────────

export function Sidebar() {
  const {
    selectedProjectId,
    selectedChatId,
    selectedBranchId,
    sidebarView,
    setSelectedChat,
    setSelectedBranch,
  } = useAppStore();

  const { mutateAsync: deleteChat } = useDeleteChat();
  const { mutateAsync: createChat, isPending: creatingChat } = useCreateChat();

  const [deleteChatTarget, setDeleteChatTarget] = useState<{ id: string; title: string } | null>(null);
  const [expandedChats, setExpandedChats] = useState<Set<string>>(new Set());
  const [showChatForm, setShowChatForm] = useState(false);
  const [newChatTitle, setNewChatTitle] = useState("");
  const chatInputRef = useRef<HTMLInputElement>(null);

  const { data: projects = [] } = useProjects();
  const { data: chats = [] } = useChats(selectedProjectId);
  const { data: branches = [] } = useBranches(selectedChatId);
  const { data: workspaceTree } = useWorkspaceTree(selectedProjectId);

  const selectedProject = projects.find((p) => p.id === selectedProjectId);

  // Auto-select first chat when project changes
  useEffect(() => {
    if (chats.length > 0 && !chats.find((c: Chat) => c.id === selectedChatId)) {
      setSelectedChat(chats[0].id);
    }
  }, [chats, selectedChatId, setSelectedChat]);

  // Auto-select first branch when chat changes
  useEffect(() => {
    if (branches.length > 0 && !branches.find((b: Branch) => b.id === selectedBranchId)) {
      setSelectedBranch(branches[0].id);
    }
  }, [branches, selectedBranchId, setSelectedBranch]);

  useEffect(() => {
    if (showChatForm) chatInputRef.current?.focus();
  }, [showChatForm]);

  function toggleBranches(chatId: string) {
    setExpandedChats((prev) => {
      const next = new Set(prev);
      if (next.has(chatId)) next.delete(chatId);
      else next.add(chatId);
      return next;
    });
  }

  async function handleCreateChat() {
    const t = newChatTitle.trim();
    if (!t) return;
    await createChat(t);
    setNewChatTitle("");
    setShowChatForm(false);
  }

  return (
    <aside
      style={{
        width: 300,
        borderRight: "1px solid var(--border)",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {/* Chats section */}
      <div style={{ padding: "10px 8px 8px", flexShrink: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
          <div className="section-label">Чаты</div>
          {selectedProjectId && (
            <button
              className="btn secondary"
              style={{ fontSize: 11, padding: "2px 8px", minHeight: "unset" }}
              onClick={() => setShowChatForm((v) => !v)}
            >
              +
            </button>
          )}
        </div>

        {showChatForm && (
          <div style={{ display: "flex", gap: 3, marginBottom: 6 }}>
            <input
              ref={chatInputRef}
              className="input"
              style={{ flex: 1, fontSize: 12, padding: "3px 7px" }}
              placeholder="Название чата"
              value={newChatTitle}
              onChange={(e) => setNewChatTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleCreateChat(); if (e.key === "Escape") setShowChatForm(false); }}
            />
            <button className="btn" style={{ fontSize: 11, padding: "2px 8px" }}
              disabled={creatingChat || !newChatTitle.trim()} onClick={handleCreateChat}>
              {creatingChat ? "…" : "✓"}
            </button>
            <button className="btn secondary" style={{ fontSize: 11, padding: "2px 6px" }}
              onClick={() => setShowChatForm(false)}>✕</button>
          </div>
        )}

        {chats.map((chat: Chat) => {
          const isSelected = chat.id === selectedChatId;
          const isExpanded = expandedChats.has(chat.id);

          return (
            <div key={chat.id} style={{ marginBottom: 2 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                {/* Branch toggle */}
                <button
                  style={{ flexShrink: 0, background: "none", border: "none", cursor: "pointer",
                    color: "var(--muted, #6b7280)", fontSize: 10, padding: "2px 3px",
                    opacity: 0.5, lineHeight: 1 }}
                  title={isExpanded ? "Свернуть ветки" : "Развернуть ветки"}
                  onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
                  onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.5")}
                  onClick={() => toggleBranches(chat.id)}
                >
                  {isExpanded ? "▾" : "▸"}
                </button>

                {/* Chat button */}
                <button
                  className={`tab${isSelected ? " active" : ""}`}
                  style={{ flex: 1, textAlign: "left", minWidth: 0,
                    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  onClick={() => setSelectedChat(chat.id)}
                >
                  {chat.title || "Без названия"}
                </button>

                {/* Delete chat */}
                <button
                  style={{ flexShrink: 0, background: "none", border: "none", cursor: "pointer",
                    color: "var(--muted, #6b7280)", fontSize: 12, padding: "2px 4px", opacity: 0.5 }}
                  title="Удалить чат"
                  onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
                  onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.5")}
                  onClick={(e) => { e.stopPropagation(); setDeleteChatTarget({ id: chat.id, title: chat.title || "Без названия" }); }}
                >
                  ✕
                </button>
              </div>

              {isExpanded && <BranchList chatId={chat.id} />}
            </div>
          );
        })}

        {chats.length === 0 && selectedProjectId && (
          <span className="hint">Нет чатов</span>
        )}
      </div>

      {/* View switcher */}
      {selectedProjectId && <SidebarViewSwitcher />}

      {/* View content */}
      {selectedProject && (
        <div style={{ flex: 1, overflowY: "auto", padding: "10px 8px" }}>
          {sidebarView === "files" && (
            <WorkspaceTree
              nodes={workspaceTree?.items ?? []}
              projectId={selectedProjectId}
              rootPath={workspaceTree?.rootPath}
            />
          )}
          {sidebarView === "memory" && <MemoryPanel project={selectedProject} />}
          {sidebarView === "settings" && <SettingsPanel project={selectedProject} />}
          {sidebarView === "tasks" && <TasksPanel />}
          {sidebarView === "lifecycle" && <LifecyclePanel />}
          {sidebarView === "profiles" && <ProfilesPanel project={selectedProject} />}
        </div>
      )}

      {deleteChatTarget && (
        <ConfirmModal
          title="Удалить чат"
          message={`Удалить чат "${deleteChatTarget.title}"? Все сообщения будут потеряны.`}
          confirmLabel="Удалить"
          onConfirm={async () => { await deleteChat(deleteChatTarget.id); setDeleteChatTarget(null); }}
          onCancel={() => setDeleteChatTarget(null)}
        />
      )}
    </aside>
  );
}
