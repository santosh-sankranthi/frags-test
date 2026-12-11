import ELK from "elkjs/lib/elk.bundled.js";
import type { Graph } from "./plan";

export const NODE_W = 220;
export const nodeH = (kind: string) => (kind === "session" ? 92 : 44);

export async function layoutGraph(g: Graph): Promise<Record<string, { x: number; y: number }>> {
  const elk = new ELK();
  const res = await elk.layout({
    id: "root",
    layoutOptions: { "elk.algorithm": "layered", "elk.direction": "RIGHT", "elk.spacing.nodeNode": "40", "elk.layered.spacing.nodeNodeBetweenLayers": "80" },
    children: g.nodes.map(n => ({ id: n.id, width: n.kind === "session" ? NODE_W : 90, height: nodeH(n.kind) })),
    edges: g.edges.map(e => ({ id: e.id, sources: [e.from], targets: [e.to] })),
  });
  return Object.fromEntries((res.children ?? []).map(c => [c.id, { x: c.x ?? 0, y: c.y ?? 0 }]));
}
