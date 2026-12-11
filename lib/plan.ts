export type Dep = { session?: string; expression?: string };
export type SessionDef = {
  prompt?: string; prePrompt?: string | string[]; preCalls?: unknown[];
  dependsOn?: Dep[]; iterateOn?: string; tools?: { name: string }[];
  resources?: { identifier: string }[]; timeout?: string; attempts?: number;
};
export type Plan = {
  sessions: Record<string, SessionDef>;
  parameters?: { name: string; schema?: { type?: string; default?: unknown; description?: string } }[];
  requiredTools?: { name: string; type: string }[];
  schema?: { properties?: Record<string, { "x-session"?: string }> };
};

export type GraphNode = {
  id: string; kind: "start" | "end" | "session";
  phases: string[]; iterateOn?: string; conditions: string[]; tools: string[];
  produces: string[]; timeout?: string; attempts?: number;
};
export type GraphEdge = { id: string; from: string; to: string; condition?: string };
export type InputField = { name: string; type: string; declared: boolean; default?: unknown; description?: string };
export type Graph = { nodes: GraphNode[]; edges: GraphEdge[]; inputs: InputField[]; resources: string[]; tools: { name: string; type: string }[] };

export function planToGraph(plan: Plan): Graph {
  const produces: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(plan.schema?.properties ?? {}))
    if (v["x-session"]) (produces[v["x-session"]] ??= []).push(k);
  const nodes: GraphNode[] = [{ id: "__start", kind: "start", phases: [], conditions: [], tools: [], produces: [] }];
  const edges: GraphEdge[] = [];
  const hasOut = new Set<string>();
  for (const [id, s] of Object.entries(plan.sessions)) {
    const phases = [s.preCalls?.length ? "preCalls" : "", s.prePrompt ? "prePrompt" : "", s.prompt ? "prompt" : ""].filter(Boolean);
    const deps = s.dependsOn ?? [];
    nodes.push({ id, kind: "session", phases, iterateOn: s.iterateOn,
      conditions: deps.filter(d => !d.session && d.expression).map(d => d.expression!),
      tools: (s.tools ?? []).map(t => t.name), produces: produces[id] ?? [], timeout: s.timeout, attempts: s.attempts });
    const sessDeps = deps.filter(d => d.session);
    if (!sessDeps.length) edges.push({ id: `__start-${id}`, from: "__start", to: id });
    for (const d of sessDeps) { edges.push({ id: `${d.session}-${id}`, from: d.session!, to: id, condition: d.expression }); hasOut.add(d.session!); }
  }
  nodes.push({ id: "__end", kind: "end", phases: [], conditions: [], tools: [], produces: [] });
  for (const id of Object.keys(plan.sessions)) if (!hasOut.has(id)) edges.push({ id: `${id}-__end`, from: id, to: "__end" });

  // inputs: declared, then detected from templates
  const inputs: InputField[] = (plan.parameters ?? []).map(p => ({ name: p.name, type: p.schema?.type ?? "string", declared: true, default: p.schema?.default, description: p.schema?.description }));
  const seen = new Set(inputs.map(i => i.name));
  const text = JSON.stringify(plan.sessions) + JSON.stringify((plan as any).vars ?? {});
  for (const m of text.matchAll(/params\.([A-Za-z_][A-Za-z0-9_]*)/g))
    if (!seen.has(m[1])) { seen.add(m[1]); inputs.push({ name: m[1], type: "string", declared: false }); }
  const resources = [...new Set(Object.values(plan.sessions).flatMap(s => (s.resources ?? []).map(r => r.identifier)))];
  return { nodes, edges, inputs, resources, tools: plan.requiredTools ?? [] };
}

