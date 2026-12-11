"use client";
import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Play, Loader2, Square } from "lucide-react";
import { useStore } from "@/lib/store";

const b64 = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] ?? ""); r.onerror = rej; r.readAsDataURL(f); });

export default function InputsPanel() {
  const { graph, workflow, params, files, setParam, setFile, run, cancel, running } = useStore();
  const [confirm, setConfirm] = useState(false);
  if (!graph || !workflow) return null;
  const plan = workflow.plan as any;
  // frags has no tool-approval step, so we warn about what the plan can do before it runs.
  const risks: string[] = [];
  (plan.requiredTools ?? []).forEach((t: any) => risks.push(`Uses tool "${t.name}" (${t.type})`));
  const sess = Object.entries(plan.sessions ?? {}) as [string, any][];
  if (!plan.requiredTools?.length && sess.some(([, s]) => s.tools?.length)) risks.push("Declares tools but no requiredTools, so frags exposes every tool configured in tools.json");
  if (plan.preCalls?.length || sess.some(([, s]) => s.preCalls?.length)) risks.push("Runs pre-calls (functions or JavaScript code) before prompts");
  const missingFiles = graph.resources.filter(r => !files[r]);
  const start = () => { if (risks.length) setConfirm(true); else run(); };
  return (
    <aside style={{ width: 290, borderLeft: "1px solid var(--line)", padding: 16, display: "flex", flexDirection: "column", gap: 12, overflow: "auto" }}>
      <b style={{ fontSize: 14 }}>Inputs</b>
      {graph.inputs.length === 0 && <div style={{ fontSize: 12, color: "var(--mute)" }}>This plan takes no parameters.</div>}
      {graph.inputs.map(i => (
        <label key={i.name} style={{ fontSize: 12, color: "var(--mute)", display: "grid", gap: 4 }}>
          <span>{i.name} <i>· {i.type}{i.declared ? (i.default === undefined ? ", required" : "") : ", detected"}</i></span>
          <input className="input" type={i.type === "integer" || i.type === "number" ? "number" : "text"} value={params[i.name] ?? ""} placeholder={i.default != null ? `default ${i.default}` : ""} onChange={e => setParam(i.name, e.target.value)} disabled={running} />
          {i.description && <span style={{ fontSize: 11 }}>{i.description}</span>}
        </label>
      ))}
      {graph.resources.map(r => (
        <label key={r} style={{ fontSize: 12, color: "var(--mute)", display: "grid", gap: 4 }}>
          <span>File: {r} {files[r] ? "✓" : <i>(required)</i>}</span>
          <input type="file" disabled={running} onChange={async e => { const f = e.target.files?.[0]; if (f) setFile(r, await b64(f)); }} />
        </label>
      ))}
      {graph.tools.length > 0 && <div style={{ fontSize: 12, color: "var(--mute)" }}>Requires: {graph.tools.map(t => t.name).join(", ")}</div>}
      <div style={{ marginTop: "auto", display: "grid", gap: 8 }}>
        {running
          ? <button className="btn" onClick={cancel} style={{ display: "flex", gap: 6, justifyContent: "center", alignItems: "center" }}><Square size={14} /> Cancel run</button>
          : null}
        <button className="btn btn-primary" onClick={start} disabled={running || missingFiles.length > 0} style={{ display: "flex", gap: 6, justifyContent: "center", alignItems: "center" }}>
          {running ? <><Loader2 size={14} className="animate-spin" /> Running…</> : <><Play size={14} /> Run workflow</>}
        </button>
      </div>
      <Dialog.Root open={confirm} onOpenChange={setConfirm}>
        <Dialog.Portal>
          <Dialog.Overlay style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)" }} />
          <Dialog.Content style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: "min(520px,94vw)", background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 12, padding: 20 }}>
            <Dialog.Title style={{ fontWeight: 600 }}>This plan can act on your machine</Dialog.Title>
            <Dialog.Description style={{ fontSize: 12, color: "var(--mute)", margin: "4px 0 10px" }}>frags has no approval step for tools, so check this before running.</Dialog.Description>
            <ul style={{ fontSize: 13, paddingLeft: 18, display: "grid", gap: 4 }}>{risks.map(r => <li key={r}>{r}</li>)}</ul>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
              <button className="btn" onClick={() => setConfirm(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={() => { setConfirm(false); run(); }}>Run anyway</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </aside>
  );
}
