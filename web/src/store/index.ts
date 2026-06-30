import { create } from "zustand";
import type { ComposerMode, SlidePanel } from "@/types";

type SidebarView = "files" | "memory" | "tasks" | "profiles" | "settings" | "lifecycle";

interface AppState {
  selectedProjectId: string | null;
  selectedChatId: string | null;
  selectedBranchId: string | null;
  sidebarView: SidebarView;

  composerMode: ComposerMode;
  composerStatusText: string;

  slidePanel: SlidePanel;

  setSelectedProject: (id: string | null) => void;
  setSelectedChat: (id: string | null) => void;
  setSelectedBranch: (id: string | null) => void;
  setSidebarView: (view: SidebarView) => void;

  setComposerState: (mode: ComposerMode, text?: string) => void;
  openSlidePanel: (kind: string, payload?: Record<string, unknown>) => void;
  closeSlidePanel: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  selectedProjectId: null,
  selectedChatId: null,
  selectedBranchId: null,
  sidebarView: "files",

  composerMode: "idle",
  composerStatusText: "",

  slidePanel: { open: false, kind: null, payload: null },

  setSelectedProject: (id) =>
    set({ selectedProjectId: id, selectedChatId: null, selectedBranchId: null }),

  setSelectedChat: (id) =>
    set({ selectedChatId: id, selectedBranchId: null }),

  setSelectedBranch: (id) => set({ selectedBranchId: id }),
  setSidebarView: (view) => set({ sidebarView: view }),

  setComposerState: (mode, text = "") =>
    set({ composerMode: mode, composerStatusText: text }),

  openSlidePanel: (kind, payload = {}) =>
    set({ slidePanel: { open: true, kind, payload } }),

  closeSlidePanel: () =>
    set({ slidePanel: { open: false, kind: null, payload: null } }),
}));
