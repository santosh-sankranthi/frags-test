"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { JsonViewer } from "json-edit-react";
import { useStore } from "@/lib/store";

export default function Results() {
  const { runs, events, viewing, openRun, closeRun, running } = useStore();
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, padding: 12, borderTop: "1px solid var(--line)", height: 190, overflow: "hidden" }}>
      <div style={{ overflow: "auto" }}>
        <b style={{ fontSize: 13 }}>Results</b> <span style={{ fontSize: 11, color: "var(--mute)" }}>click a result to open the JSON viewer</span>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
          {runs.length === 0 && <span style={{ fontSize: 12, color: "var(--mute)" }}>{running ? "Run in progress…" : "No runs yet."}</span>}
          {runs.filter(r => r.status !== "running").map(r => <button key={r.id} className="btn" onClick={() => openRun(r.id)} title={r.error ?? ""} style={{ borderColor: r.status === "succeeded" ? "var(--good)" : r.status === "cancelled" ? "var(--line)" : "var(--bad)" }}>{new Date(r.startedAt).toLocaleTimeString([], { hour12: false })} · {r.status}{r.resultBytes ? ` · ${(r.resultBytes / 1024).toFixed(1)} KB` : ""}</button>)}
        </div>
      </div>
      <div style={{ overflow: "auto", fontSize: 11, color: "var(--mute)", fontFamily: "ui-monospace,monospace" }}>
        <b style={{ fontSize: 13, color: "var(--ink)", fontFamily: "inherit" }}>Timeline</b>
        {[...events].reverse().map((e, i) => <div key={i}>{e}</div>)}
      </div>
      <Dialog.Root open={!!viewing} onOpenChange={o => !o && closeRun()}>
        <Dialog.Portal>
          <Dialog.Overlay style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)" }} />
          <Dialog.Content style={{ position: "fixed", top: 0, right: 0, bottom: 0, width: "min(640px,96vw)", background: "var(--panel)", borderLeft: "1px solid var(--line)", padding: 16, overflow: "auto" }}>
            <Dialog.Title style={{ fontWeight: 600, marginBottom: 4 }}>Result JSON</Dialog.Title>
            <Dialog.Description style={{ fontSize: 12, color: "var(--mute)", marginBottom: 10 }}>{viewing && new Date(viewing.startedAt).toLocaleString()} · {viewing?.status} (read-only)</Dialog.Description>
            {viewing?.error && <div style={{ color: "var(--bad)", fontSize: 12, marginBottom: 8 }}>{viewing.error}</div>}
            {viewing && viewing.result !== undefined && <JsonViewer data={viewing.result as object} theme={{ container: { backgroundColor: "transparent", fontFamily: "ui-monospace,monospace" }, property: "#9bb4ff", string: "#7fd6a8", number: "#f5a524", boolean: "#f1556c", iconCollection: "#8b93a5", bracket: "#8b93a5" }} collapse={2} minWidth="100%" />}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
