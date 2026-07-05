import { useEffect, useRef } from "react";
import { useMessages, invalidateBranch, isVisibleChatMessage } from "@/hooks/useMessages";
import { useRuns, hasActiveRun } from "@/hooks/useRuns";
import { useTasks } from "@/hooks/useTasks";
import { useProjects } from "@/hooks/useProjects";
import { useAppStore } from "@/store";
import { useQueryClient } from "@tanstack/react-query";
import { Topbar } from "@/components/Topbar";
import { Sidebar } from "@/components/Sidebar";
import { MessageCard } from "@/components/MessageCard";
import { Composer } from "@/components/Composer";
import { SlidePanel } from "@/components/SlidePanel";
import "./app.css";

export default function App() {
  const { selectedProjectId, selectedBranchId, composerMode, composerStatusText, setComposerState } = useAppStore();

  const { data: projects = [] } = useProjects();
  const { data: messages = [] } = useMessages(selectedBranchId);
  const { data: runs = [] } = useRuns(selectedBranchId);
  const { data: tasks = [] } = useTasks(selectedBranchId);
  const visibleMessages = messages.filter(isVisibleChatMessage);

  const activeRun = hasActiveRun(runs);
  const activeRunId = runs.find((r) => r.status === "running" || r.status === "queued")?.id ?? null;
  const currentTask = tasks[0] ?? null;
  const selectedProject = projects.find((p) => p.id === selectedProjectId);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const qc = useQueryClient();
  const prevActiveRun = useRef(activeRun);
  useEffect(() => {
    const wasActive = prevActiveRun.current;
    prevActiveRun.current = activeRun;
    if (wasActive && !activeRun) {
      setComposerState("idle");
      if (selectedBranchId) invalidateBranch(qc, selectedBranchId);
    }
  }, [activeRun, selectedBranchId, qc, setComposerState]);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ block: "end" });
      const container = messagesContainerRef.current;
      if (container) {
        container.scrollTop = container.scrollHeight;
      }
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [selectedProjectId, selectedBranchId, visibleMessages.length]);

  return (
    <div className="app-shell">
      <Topbar />

      <div className="workspace">
        <Sidebar />

        <main className="main-area">
          {!selectedProjectId ? (
            <div className="placeholder-card empty">
              <p>Выбери проект из вкладок выше</p>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: "0 16px", width: "100%", maxWidth: 900, boxSizing: "border-box" }}>
              <div ref={messagesContainerRef} style={{ flex: 1, overflowY: "auto", paddingTop: 12, minHeight: 0 }}>
                {visibleMessages.length === 0 && selectedBranchId && (
                  <div className="placeholder-card empty">
                    <p>Нет сообщений. Начни разговор.</p>
                  </div>
                )}
                {visibleMessages.map((msg) => (
                  <MessageCard key={msg.id} message={msg} />
                ))}
                <div ref={messagesEndRef} />
              </div>

              <Composer
                activeRun={activeRun}
                composerMode={composerMode}
                composerStatusText={composerStatusText}
                currentTask={currentTask}
                activeRunId={activeRunId}
              />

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
                    Composer и SlidePanel — Phase 4.
                  </p>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      <SlidePanel />
    </div>
  );
}
