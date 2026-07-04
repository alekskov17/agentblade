import { useAppStore } from "@/store";

type View = "files" | "memory" | "tasks" | "profiles" | "settings" | "lifecycle";

const VIEWS: { id: View; label: string; icon: string }[] = [
  { id: "files", label: "Файлы", icon: "📁" },
  { id: "memory", label: "Память", icon: "🧠" },
  { id: "tasks", label: "Задачи", icon: "⚡" },
  { id: "lifecycle", label: "Lifecycle", icon: "🔄" },
  { id: "profiles", label: "Профили", icon: "👤" },
  { id: "settings", label: "Настройки", icon: "⚙️" },
];

export function SidebarViewSwitcher() {
  const { sidebarView, setSidebarView } = useAppStore();

  return (
    <div
      style={{
        display: "flex",
        gap: 2,
        padding: "6px 8px",
        borderBottom: "1px solid var(--border)",
        flexShrink: 0,
      }}
    >
      {VIEWS.map((v) => (
        <button
          key={v.id}
          title={v.label}
          aria-selected={sidebarView === v.id}
          onClick={() => setSidebarView(v.id as Parameters<typeof setSidebarView>[0])}
          style={{
            flex: 1,
            padding: "4px 0",
            borderRadius: 5,
            border: "none",
            background: sidebarView === v.id ? "var(--accent-dim, rgba(37,99,235,0.2))" : "transparent",
            cursor: "pointer",
            fontSize: 14,
            opacity: sidebarView === v.id ? 1 : 0.5,
          }}
        >
          {v.icon}
        </button>
      ))}
    </div>
  );
}
