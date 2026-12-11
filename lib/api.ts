import type { Plan } from "./plan";

export const API = process.env.NEXT_PUBLIC_API ?? "http://127.0.0.1:3001";

export type WorkflowDto = { id: string; name: string; format: "yaml" | "fml"; source: string; planYaml: string; plan: Plan };
export type WorkflowSummary = { id: string; name: string; format: string; updatedAt: string; lastRun: null | { status: string; startedAt: string } };
export type RunDto = { id: string; workflowId: string; status: "running" | "succeeded" | "failed" | "cancelled"; error?: string | null; params: Record<string, unknown>; startedAt: string; endedAt?: string | null; resultBytes?: number; result?: unknown };
export type FragsEvent = { component: string; type: string; time: string; message?: string; session?: string; iteration?: number; error?: string; content?: unknown };
export class ApiError extends Error { constructor(message: string, public line?: number, public column?: number) { super(message); } }

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch(API + path, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError("Cannot reach the gateway on " + API + ". Is it running? (npm start)"); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error?.message ?? `Request failed (${res.status})`, data?.error?.line, data?.error?.column);
  return data as T;
}
export const api = {
  health: () => call<{ gateway: boolean; frags: boolean; fml: boolean; engine: string; fragsLog: string[] }>("GET", "/api/health"),
  parse: (source: string) => call<{ format: string }>("POST", "/api/plans/parse", { source }),
  createWorkflow: (name: string, source: string) => call<WorkflowDto>("POST", "/api/workflows", { name, source }),
  listWorkflows: () => call<WorkflowSummary[]>("GET", "/api/workflows"),
  getWorkflow: (id: string) => call<WorkflowDto>("GET", `/api/workflows/${id}`),
  deleteWorkflow: (id: string) => call<{ ok: boolean }>("DELETE", `/api/workflows/${id}`),
  listRuns: (id: string) => call<RunDto[]>("GET", `/api/workflows/${id}/runs`),
  getRun: (id: string) => call<RunDto>("GET", `/api/runs/${id}`),
  startRun: (id: string, params: Record<string, string>, resources: Record<string, string>) => call<{ runId: string }>("POST", `/api/workflows/${id}/runs`, { params, resources }),
  cancel: (runId: string) => call<{ ok: boolean }>("POST", `/api/runs/${runId}/cancel`),
  events: (runId: string) => new EventSource(`${API}/api/runs/${runId}/events`),
};
