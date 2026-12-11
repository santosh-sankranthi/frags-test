"use client";
import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useDropzone } from "react-dropzone";
import CodeMirror from "@uiw/react-codemirror";
import { yaml } from "@codemirror/lang-yaml";
import { Upload } from "lucide-react";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { SAMPLE, SAMPLE_FML } from "@/lib/sample";

export default function CreateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = useState(""); const [text, setText] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const setWorkflow = useStore(s => s.setWorkflow);
  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: { "text/yaml": [".yaml", ".yml", ".fml"], "text/plain": [".fml"] }, multiple: false,
    onDrop: async ([f]) => { if (!f) return; setText(await f.text()); setName(n => n || f.name.replace(/\.(ya?ml|fml)$/, "")); setError(""); },
  });
  const create = async () => {
    setBusy(true);
    try {
      const w = await api.createWorkflow(name || "untitled-workflow", text);
      setWorkflow(w); setError(""); onOpenChange(false);
    } catch (e) {
      const err = e as Error & { line?: number; column?: number };
      setError(err.line ? `Line ${err.line}${err.column ? ", column " + err.column : ""}: ${err.message}` : err.message);
    } finally { setBusy(false); }
  };
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)" }} />
        <Dialog.Content style={{ position: "fixed", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: "min(860px,94vw)", background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 12, padding: 20 }}>
          <Dialog.Title style={{ fontSize: 17, fontWeight: 600 }}>Create new workflow</Dialog.Title>
          <Dialog.Description style={{ fontSize: 12, color: "var(--mute)", margin: "2px 0 12px" }}>Paste a plan or drop a .yaml / .yml / .fml file. FML is compiled by the gateway.</Dialog.Description>
          <input className="input" placeholder="Workflow name" value={name} onChange={e => setName(e.target.value)} style={{ marginBottom: 12, maxWidth: 320 }} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 240px", gap: 12 }}>
            <div style={{ border: "1px solid var(--line)", borderRadius: 8, overflow: "hidden", height: 300 }}>
              <CodeMirror value={text} height="300px" theme="dark" extensions={[yaml()]} placeholder="Paste YAML or FML here…" onChange={v => { setText(v); setError(""); }} />
            </div>
            <div {...getRootProps()} style={{ border: `2px dashed ${isDragActive ? "var(--accent)" : "var(--line)"}`, borderRadius: 8, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, textAlign: "center", padding: 12, color: "var(--mute)", fontSize: 13, cursor: "pointer" }}>
              <input {...getInputProps()} /><Upload size={22} />Drop a .yaml, .yml or .fml file<span style={{ fontSize: 11 }}>or click to browse</span>
            </div>
          </div>
          {error && <pre style={{ color: "var(--bad)", fontSize: 12, marginTop: 8, whiteSpace: "pre-wrap", maxHeight: 90, overflow: "auto" }}>{error}</pre>}
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 14 }}>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn" onClick={() => { setText(SAMPLE); setName("sample-research"); setError(""); }}>Load YAML sample</button>
              <button className="btn" onClick={() => { setText(SAMPLE_FML); setName("sample-fml"); setError(""); }}>Load FML sample</button>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn" onClick={() => onOpenChange(false)}>Cancel</button>
              <button className="btn btn-primary" disabled={!text.trim() || busy} onClick={create}>{busy ? "Checking…" : "Create"}</button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
