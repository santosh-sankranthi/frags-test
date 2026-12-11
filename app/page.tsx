"use client";
import { useEffect, useState } from "react";
import { Plus, Trash2, ArrowLeft } from "lucide-react";
import CreateDialog from "@/components/CreateDialog";
import Canvas from "@/components/Canvas";
import InputsPanel from "@/components/InputsPanel";
import Results from "@/components/Results";
import WorkflowList from "@/components/WorkflowList";
import { useStore } from "@/lib/store";
import { api } from "@/lib/api";

export default function Page() {
  const [open, setOpen] = useState(false);
  const [health, setHealth] = useState<{ ok: boolean; text: string }>({ ok: true, text: "" });
  const { workflow, graph, status, running, refresh, closeWorkflow, removeWorkflow, error } = useStore();
  useEffect(() => {
    refresh();
    const check = () => api.health().then(h => setHealth(h.frags ? { ok: true, text: h.fml ? "" : "FML compiler not found: FML plans can't be created (npm run setup)" } : { ok: false, text: "frags is not running. " + (h.fragsLog.join(" | ") || "Set FRAGS_BIN and restart.") })).catch(e => setHealth({ ok: false, text: e.message }));
    check(); const t = setInterval(check, 15000); return () => clearInterval(t);
  }, [refresh]);
  const vals = Object.values(status); const c = (k: string) => vals.filter(v => v === k).length;
  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", borderBottom: "1px solid var(--line)" }}>
        <b>frags</b>
        {workflow ? (
          <>
            <button className="btn" style={{ display: "flex", gap: 6, alignItems: "center" }} title={running ? "Wait for the run to finish or cancel it first" : "Back to saved workflows"} disabled={running} onClick={closeWorkflow}><ArrowLeft size={14} /> Workflows</button>
            <span style={{ fontWeight: 600, fontSize: 14 }}>{workflow.name}</span>
          </>
        ) : <span style={{ fontSize: 14, color: "var(--mute)" }}>Workflows</span>}
        {workflow && <button className="btn" title="Delete this workflow (run history is kept)" disabled={running} onClick={() => confirm(`Delete "${workflow.name}"?`) && removeWorkflow()}><Trash2 size={13} /></button>}
        {vals.length > 0 && <span style={{ fontSize: 12, color: "var(--mute)" }}>{running ? "Running" : "Finished"} · {c("done")} done, {c("running")} running, {c("waiting")} waiting, {c("skipped")} skipped, {c("failed")} failed</span>}
        <button className="btn btn-primary" style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center" }} onClick={() => setOpen(true)}><Plus size={14} /> New workflow</button>
      </header>
      {(!health.ok || health.text) && <div style={{ background: health.ok ? "rgba(245,165,36,.15)" : "rgba(241,85,108,.15)", color: health.ok ? "var(--warn)" : "var(--bad)", fontSize: 12, padding: "6px 16px" }}>{health.text}</div>}
      {error && <div style={{ background: "rgba(241,85,108,.15)", color: "var(--bad)", fontSize: 12, padding: "6px 16px" }}>{error}</div>}
      {graph ? (
        <>
          <div style={{ flex: 1, display: "flex", minHeight: 0 }}><div style={{ flex: 1 }}><Canvas key={workflow?.id} /></div><InputsPanel /></div>
          <Results />
        </>
      ) : (
        <WorkflowList />
      )}
      <CreateDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}
