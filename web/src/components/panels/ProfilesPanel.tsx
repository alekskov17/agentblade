import { useAppStore } from "@/store";
import { useUserProfiles } from "@/hooks/useUserProfiles";
import { api } from "@/api/client";
import { useQueryClient } from "@tanstack/react-query";
import type { Project } from "@/types";

interface Props {
  project: Project;
}

export function ProfilesPanel({ project }: Props) {
  const { openSlidePanel } = useAppStore();
  const { data: profiles = [] } = useUserProfiles();
  const qc = useQueryClient();
  const activeId = project.userProfile?.id ?? "";

  const assign = async (profileId: string) => {
    await api.patch(`/projects/${project.id}/settings`, { userProfileId: profileId });
    qc.invalidateQueries({ queryKey: ["projects"] });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <button className="btn" onClick={() => openSlidePanel("user-profile-settings", { create: true })}>
        + New Profile
      </button>
      {profiles.length === 0 && <div className="hint">Профилей пока нет.</div>}
      {profiles.map((profile) => (
        <div key={profile.id} className="mini-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div>
              <div className="item-title">{profile.name}</div>
              <div className="item-meta">{profile.description ?? "Без описания"}</div>
            </div>
            {profile.id === activeId && (
              <span style={{ fontSize: 10, opacity: 0.6 }}>active</span>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
            <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
              onClick={() => openSlidePanel("user-profile-settings", { profileId: profile.id })}>
              Edit
            </button>
            <button className="btn secondary" style={{ fontSize: 11, padding: "3px 8px" }}
              onClick={() => assign(profile.id)}>
              Use
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
