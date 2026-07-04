import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { useDeleteWorkspaceFile, useRefreshWorkspaceTree, useUploadWorkspaceFile } from "@/hooks/useWorkspaceTree";
import { ConfirmModal } from "@/components/ConfirmModal";
import type { WorkspaceTreeNode } from "@/types";
import { useAppStore } from "@/store";

interface NodeProps {
  node: WorkspaceTreeNode;
  depth: number;
  collapsed: Set<string>;
  selected: string | null;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
  onDelete: (path: string) => void;
}

function TreeNode({ node, depth, collapsed, selected, onToggle, onSelect, onDelete }: NodeProps) {
  const isDir = node.type === "directory";
  const hasChildren = isDir && (node.children?.length ?? 0) > 0;
  const isCollapsed = collapsed.has(node.path);
  const isSelected = selected === node.path;

  return (
    <div>
      <div
        className={!isDir ? "file-node-row" : undefined}
        onClick={() => isDir ? onToggle(node.path) : onSelect(node.path)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: "2px 0",
          paddingLeft: depth * 12,
          fontSize: 12,
          cursor: "pointer",
          borderRadius: 4,
          background: isSelected ? "var(--accent-dim, rgba(37,99,235,0.15))" : "transparent",
          userSelect: "none",
        }}
      >
        <span style={{ opacity: 0.4, fontSize: 9, width: 10, flexShrink: 0 }}>
          {isDir ? (hasChildren ? (isCollapsed ? "▶" : "▼") : "▷") : ""}
        </span>
        <span style={{ opacity: 0.7, flexShrink: 0 }}>
          {isDir ? (isCollapsed ? "📁" : "📂") : "📄"}
        </span>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
          {node.name}
        </span>
        {!isDir && (
          <button
            onClick={(e) => { e.stopPropagation(); onDelete(node.path); }}
            title="Удалить"
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              opacity: 0,
              color: "var(--danger, #dc2626)",
              fontSize: 11,
              padding: "0 2px",
              flexShrink: 0,
            }}
            className="tree-delete-btn"
          >
            ✕
          </button>
        )}
      </div>
      {isDir && !isCollapsed && node.children?.map((child) => (
        <TreeNode
          key={child.path}
          node={child}
          depth={depth + 1}
          collapsed={collapsed}
          selected={selected}
          onToggle={onToggle}
          onSelect={onSelect}
          onDelete={onDelete}
        />
      ))}
    </div>
  );
}

interface Props {
  nodes: WorkspaceTreeNode[];
  projectId?: string | null;
  rootPath?: string;
}

function buildNodeMap(nodes: WorkspaceTreeNode[], map = new Map<string, WorkspaceTreeNode>()) {
  for (const node of nodes) {
    map.set(node.path, node);
    if (node.children?.length) buildNodeMap(node.children, map);
  }
  return map;
}

function getParentDirectory(filePath: string): string {
  const idx = filePath.lastIndexOf("/");
  return idx === -1 ? "" : filePath.slice(0, idx);
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function WorkspaceTree({ nodes, rootPath }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { mutateAsync: deleteFile } = useDeleteWorkspaceFile();
  const { mutateAsync: uploadFile, isPending: isUploading } = useUploadWorkspaceFile();
  const { refresh } = useRefreshWorkspaceTree();
  const { openSlidePanel } = useAppStore();
  const nodeMap = useMemo(() => buildNodeMap(nodes), [nodes]);

  const toggle = useCallback((path: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.has(path) ? next.delete(path) : next.add(path);
      return next;
    });
  }, []);

  const select = useCallback((path: string) => {
    setSelected(path);
    openSlidePanel("workspace-file-detail", { path });
  }, [openSlidePanel]);

  // Ctrl+C copies selected path
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "c" && selected) {
        navigator.clipboard.writeText(selected);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [selected]);

  const handleUploadClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleUploadChange = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const selectedNode = selected ? nodeMap.get(selected) ?? null : null;
    const directoryPath = selectedNode?.type === "directory"
      ? selectedNode.path
      : selectedNode?.type === "file"
        ? getParentDirectory(selectedNode.path)
        : "";

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await uploadFile({
        fileName: file.name,
        directoryPath,
        contentBase64: toBase64(bytes),
      });
      setSelected(directoryPath ? `${directoryPath}/${file.name}` : file.name);
    } finally {
      event.target.value = "";
    }
  }, [nodeMap, selected, uploadFile]);

  if (nodes.length === 0) {
    return (
      <>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, gap: 8 }}>
          <div className="section-label" style={{ marginBottom: 0 }}>Файлы проекта</div>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              ref={fileInputRef}
              type="file"
              style={{ display: "none" }}
              onChange={handleUploadChange}
            />
            <button
              className="btn secondary"
              style={{ fontSize: 11, padding: "2px 8px", minHeight: "unset" }}
              onClick={handleUploadClick}
              disabled={isUploading}
              title="Загрузить файл"
            >
              {isUploading ? "…" : "Upload"}
            </button>
            <button
              className="btn secondary"
              style={{ fontSize: 11, padding: "2px 8px", minHeight: "unset" }}
              onClick={refresh}
              title="Обновить дерево"
            >
              ↻
            </button>
          </div>
        </div>
        <div className="hint" style={{ fontStyle: "italic", fontSize: 11 }}>Workspace пуст</div>
        {rootPath && (
          <div style={{ marginTop: 4, fontSize: 10, opacity: 0.3, wordBreak: "break-all" }}>{rootPath}</div>
        )}
      </>
    );
  }

  return (
    <>
      <style>{`.tree-delete-btn { visibility: hidden; } .file-node-row:hover .tree-delete-btn { visibility: visible !important; opacity: 1 !important; }`}</style>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, gap: 8 }}>
        <div className="section-label" style={{ marginBottom: 0 }}>Файлы проекта</div>
        <div style={{ display: "flex", gap: 6 }}>
          <input
            ref={fileInputRef}
            type="file"
            style={{ display: "none" }}
            onChange={handleUploadChange}
          />
          <button
            className="btn secondary"
            style={{ fontSize: 11, padding: "2px 8px", minHeight: "unset" }}
            onClick={handleUploadClick}
            disabled={isUploading}
            title="Загрузить файл"
          >
            {isUploading ? "…" : "Upload"}
          </button>
          <button
            className="btn secondary"
            style={{ fontSize: 11, padding: "2px 8px", minHeight: "unset" }}
            onClick={refresh}
            title="Обновить дерево"
          >
            ↻
          </button>
        </div>
      </div>
      <div style={{ fontSize: 12 }}>
        {nodes.map((node) => (
          <TreeNode
            key={node.path}
            node={node}
            depth={0}
            collapsed={collapsed}
            selected={selected}
            onToggle={toggle}
            onSelect={select}
            onDelete={setDeleteTarget}
          />
        ))}
      </div>
      {selected && (
        <div style={{ marginTop: 4, fontSize: 11, opacity: 0.5 }}>
          {selected} — Ctrl+C копировать
        </div>
      )}
      {rootPath && (
        <div style={{ marginTop: 4, fontSize: 10, opacity: 0.3, wordBreak: "break-all" }}>{rootPath}</div>
      )}

      {deleteTarget && (
        <ConfirmModal
          title="Удалить файл"
          message={`Удалить «${deleteTarget}»? Это действие нельзя отменить.`}
          confirmLabel="Удалить"
          onConfirm={async () => {
            await deleteFile(deleteTarget);
            if (selected === deleteTarget) setSelected(null);
            setDeleteTarget(null);
          }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </>
  );
}
