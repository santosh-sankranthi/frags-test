"use client";
import { Trash2, Play } from "lucide-react";
import { useStore } from "@/lib/store";
import { api } from "@/lib/api";

const COLOR: Record<string, string> = { succeeded: "var(--good)", failed: "var(--bad)", running: "var(--accent)", cancelled: "var(--warn)" };

const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};

// The landing page: every saved workflow, newest first. Click one to open it and fill in its inputs.
export default function WorkflowList() {
  const { workflows, openWorkflow, refresh } = useStore();
  const remove = async (id: string, name: string) => {
    if (!confirm(`Delete "${name}"? Its run history is kept.`)) return;
    try { await api.deleteWorkflow(id); } catch {}
    refresh();
  };
  return (
    <div style={{ flex: 1, overflow: "auto", padding: "28px 16px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
          <b style={{ fontSize: 17 }}>Saved workflows</b>
          <span style={{ marginLeft: 8, fontSize: 12, color: "var(--mute)" }}>{workflows.length}</span>
        </div>
        {workflows.length === 0 ? (
          <div style={{ border: "1px dashed var(--line)", borderRadius: 10, padding: 32, textAlign: "center", color: "var(--mute)", fontSize: 13 }}>
            Nothing saved yet. Use “New workflow” (top right) and it will be kept here.
          </div>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {workflows.map(w => (
              <div key={w.id} role="button" tabIndex={0} onClick={() => openWorkflow(w.id)} onKeyDown={e => (e.key === "Enter" || e.key === " ") && openWorkflow(w.id)}
                style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 10, cursor: "pointer" }}
                onMouseEnter={e => (e.currentTarget.style.borderColor = "var(--accent)")} onMouseLeave={e => (e.currentTarget.style.borderColor = "var(--line)")}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{w.name}</div>
                  <div style={{ fontSize: 12, color: "var(--mute)", marginTop: 2 }}>
                    {w.format.toUpperCase()} · saved {ago(w.updatedAt)}
                    {w.lastRun
                      ? <> · last run <span style={{ color: COLOR[w.lastRun.status] ?? "var(--mute)" }}>{w.lastRun.status}</span> {ago(w.lastRun.startedAt)}</>
                      : " · never run"}
                  </div>
                </div>
                <span className="btn" style={{ display: "flex", gap: 6, alignItems: "center" }}><Play size={13} /> Open &amp; run</span>
                <button className="btn" title="Delete this workflow (run history is kept)" aria-label={`Delete ${w.name}`} onClick={e => { e.stopPropagation(); remove(w.id, w.name); }}><Trash2 size={13} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
