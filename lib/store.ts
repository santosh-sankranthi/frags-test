import { create } from "zustand";
import { planToGraph, type Graph } from "./plan";
import { api, type FragsEvent, type RunDto, type WorkflowDto, type WorkflowSummary } from "./api";

export type SStatus = "waiting" | "running" | "done" | "failed" | "skipped";
type Outcome = null | { ok: boolean; text: string };

type S = {
  workflow: WorkflowDto | null; graph: Graph | null; workflows: WorkflowSummary[];
  params: Record<string, string>; files: Record<string, string>;
  running: boolean; runId: string | null; startedAt: number;
  status: Record<string, SStatus>; iter: Record<string, number>; phase: Record<string, string>;
  failed: Record<string, boolean>; errors: Record<string, string>;
  outcome: Outcome; events: string[]; runs: RunDto[]; viewing: RunDto | null; error: string;
  refresh: () => Promise<void>;
  openWorkflow: (id: string) => Promise<void>;
  setWorkflow: (w: WorkflowDto) => void;
  removeWorkflow: () => Promise<void>;
  closeWorkflow: () => void;
  setParam: (k: string, v: string) => void;
  setFile: (name: string, b64: string) => void;
  run: () => Promise<void>;
  cancel: () => Promise<void>;
  openRun: (id: string) => Promise<void>;
  closeRun: () => void;
};

const t = () => new Date().toLocaleTimeString([], { hour12: false });
const blank = { status: {}, iter: {}, phase: {}, failed: {}, errors: {}, outcome: null, events: [], running: false, runId: null, error: "" };

export const useStore = create<S>((set, get) => {
  const initStatus = (g: Graph) => Object.fromEntries(g.nodes.filter(n => n.kind === "session").map(n => [n.id, "waiting" as SStatus]));

  // One frags event -> state. These are the shapes frags streams (component/type/session/iteration).
  const apply = (e: FragsEvent) => {
    const s = e.session; const log = (m: string) => set(x => ({ events: [...x.events, `${t()}  ${m}`] }));
    if (!s) return;
    const bad = e.type === "error" && ["worker", "prompt", "prePrompt"].includes(e.component);
    if (e.component === "session" && e.type === "start") { set(x => ({ status: { ...x.status, [s]: "running" } })); log(`${s} started`); }
    else if (e.component === "session" && e.type === "end") { set(x => ({ status: { ...x.status, [s]: x.failed[s] ? "failed" : "done" }, phase: { ...x.phase, [s]: "" } })); log(`${s} ${get().failed[s] ? "failed" : "done"}`); }
    else if (bad) { set(x => ({ failed: { ...x.failed, [s]: true }, status: { ...x.status, [s]: "failed" }, errors: { ...x.errors, [s]: e.error ?? e.message ?? "error" } })); log(`${s} error: ${e.error ?? e.message ?? ""}`); }
    else if (e.component === "computeUnit" && e.iteration != null) set(x => ({ iter: { ...x.iter, [s]: e.iteration! + 1 } }));
    else if ((e.component === "prompt" || e.component === "prePrompt") && e.type === "start") set(x => ({ phase: { ...x.phase, [s]: e.component } }));
  };

  const watch = (runId: string) => {
    const es = api.events(runId);
    es.addEventListener("frags", m => apply(JSON.parse((m as MessageEvent).data)));
    es.addEventListener("end", m => {
      es.close();
      const d = JSON.parse((m as MessageEvent).data) as { status: string; error?: string };
      const ok = d.status === "succeeded"; const secs = ((Date.now() - get().startedAt) / 1000).toFixed(1);
      set(x => ({
        running: false, phase: {},
        status: Object.fromEntries(Object.entries(x.status).map(([k, v]) => [k, v === "waiting" ? "skipped" : v === "running" ? "failed" : v])) as Record<string, SStatus>,
        outcome: { ok, text: ok ? `Completed in ${secs}s` : d.status === "cancelled" ? "Cancelled" : `Failed: ${d.error ?? "unknown error"}` },
        events: [...x.events, `${t()}  run ${d.status}${d.error ? ": " + d.error : ""}`],
      }));
      get().workflow && api.listRuns(get().workflow!.id).then(runs => set({ runs })).catch(() => {});
      get().refresh();
    });
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) set({ error: "Lost the event stream to the gateway." }); };
  };

  return {
    workflow: null, graph: null, workflows: [], params: {}, files: {}, startedAt: 0, runs: [], viewing: null, ...blank,
    refresh: async () => { try { set({ workflows: await api.listWorkflows() }); } catch {} },
    setWorkflow: (w) => {
      const graph = planToGraph(w.plan);
      set({ workflow: w, graph, params: Object.fromEntries(graph.inputs.map(i => [i.name, i.default != null ? String(i.default) : ""])), files: {}, runs: [], viewing: null, ...blank });
      api.listRuns(w.id).then(runs => set({ runs })).catch(() => {});
      get().refresh();
    },
    openWorkflow: async (id) => { try { get().setWorkflow(await api.getWorkflow(id)); } catch (e) { set({ error: (e as Error).message }); } },
    removeWorkflow: async () => { const w = get().workflow; if (!w) return; await api.deleteWorkflow(w.id); set({ workflow: null, graph: null, runs: [], ...blank }); get().refresh(); },
    // back to the list of saved workflows (a run in progress keeps going on the gateway and shows in its history)
    closeWorkflow: () => { set({ workflow: null, graph: null, runs: [], viewing: null, ...blank }); get().refresh(); },
    setParam: (k, v) => set(s => ({ params: { ...s.params, [k]: v } })),
    setFile: (name, b64) => set(s => ({ files: { ...s.files, [name]: b64 } })),
    run: async () => {
      const { workflow, graph, params, files } = get(); if (!workflow || !graph) return;
      set({ ...blank, running: true, startedAt: Date.now(), status: initStatus(graph), events: [`${t()}  run requested`] });
      try {
        const { runId } = await api.startRun(workflow.id, params, files);
        set({ runId }); watch(runId);
      } catch (e) { set({ running: false, error: (e as Error).message, status: {}, events: [] }); }
    },
    cancel: async () => { const id = get().runId; if (id) { try { await api.cancel(id); } catch (e) { set({ error: (e as Error).message }); } } },
    openRun: async (id) => { try { set({ viewing: await api.getRun(id) }); } catch (e) { set({ error: (e as Error).message }); } },
    closeRun: () => set({ viewing: null }),
  };
});
