import { create } from "zustand";

type SidebarView = "files" | "memory" | "tasks" | "profiles" | "settings" | "lifecycle";

interface AppState {
  selectedProjectId: string | null;
  selectedChatId: string | null;
  selectedBranchId: string | null;
  sidebarView: SidebarView;

  setSelectedProject: (id: string | null) => void;
  setSelectedChat: (id: string | null) => void;
  setSelectedBranch: (id: string | null) => void;
  setSidebarView: (view: SidebarView) => void;
}

export const useAppStore = create<AppState>((set) => ({
  selectedProjectId: null,
  selectedChatId: null,
  selectedBranchId: null,
  sidebarView: "files",

  setSelectedProject: (id) => set({ selectedProjectId: id }),
  setSelectedChat: (id) => set({ selectedChatId: id }),
  setSelectedBranch: (id) => set({ selectedBranchId: id }),
  setSidebarView: (view) => set({ sidebarView: view }),
}));
