"use client";
import { useEffect, useMemo, useState } from "react";
import { ReactFlow, Background, Controls, Handle, Position, MarkerType, type Node, type Edge, type NodeProps } from "@xyflow/react";
import { layoutGraph, NODE_W, nodeH } from "@/lib/layout";
import { useStore, type SStatus } from "@/lib/store";
import type { GraphNode } from "@/lib/plan";

const COLOR: Record<SStatus, string> = { waiting: "var(--line)", running: "var(--accent)", done: "var(--good)", failed: "var(--bad)", skipped: "var(--line)" };

function SessionNode({ data }: NodeProps) {
  const n = (data as { n: GraphNode }).n;
  const status = useStore(s => s.status[n.id]) ?? "waiting";
  const iter = useStore(s => s.iter[n.id]); const phase = useStore(s => s.phase[n.id]);
  const label = status === "running" ? `running${iter ? ` · item ${iter}` : ""}` : status;
  return (
    <div className={status === "running" ? "pulse" : ""} style={{ width: NODE_W, border: `2px ${status === "skipped" ? "dashed" : "solid"} ${COLOR[status]}`, borderRadius: 10, background: "var(--panel)", padding: "8px 10px", opacity: status === "skipped" ? 0.5 : 1 }}>
      <Handle type="target" position={Position.Left} /><Handle type="source" position={Position.Right} />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <b style={{ fontSize: 13 }}>{n.id}</b>
        <span style={{ fontSize: 11, color: COLOR[status] === "var(--line)" ? "var(--mute)" : COLOR[status] }}>{status === "done" ? "✓ " : status === "failed" ? "✗ " : ""}{label}</span>
      </div>
      <div style={{ display: "flex", gap: 4, marginTop: 6, flexWrap: "wrap" }}>
        {n.phases.map(p => <span key={p} style={{ fontSize: 10, padding: "1px 6px", borderRadius: 99, border: "1px solid var(--line)", background: phase === p && status === "running" ? "var(--accent)" : "transparent", color: phase === p && status === "running" ? "#fff" : "var(--mute)" }}>{p}</span>)}
        {n.iterateOn && <span style={{ fontSize: 10, color: "var(--warn)" }}>↻ each {n.iterateOn}</span>}
        {n.conditions.length > 0 && <span style={{ fontSize: 10, color: "var(--warn)" }}>? conditional</span>}
      </div>
      {n.produces.length > 0 && <div style={{ fontSize: 10, color: "var(--mute)", marginTop: 4 }}>produces: {n.produces.join(", ")}</div>}
    </div>
  );
}
function TerminalNode({ data }: NodeProps) {
  const d = data as { n: GraphNode };
  const outcome = useStore(s => s.outcome); const running = useStore(s => s.running);
  const end = d.n.kind === "end";
  const color = end && outcome ? (outcome.ok ? "var(--good)" : "var(--bad)") : "var(--line)";
  return (
    <div style={{ width: 90, boxSizing: "border-box", textAlign: "center", border: `2px solid ${color}`, borderRadius: 99, padding: "10px 12px", background: end && outcome ? (outcome.ok ? "rgba(52,195,143,.15)" : "rgba(241,85,108,.15)") : "var(--panel)", fontSize: 12 }}>
      <Handle type="target" position={Position.Left} /><Handle type="source" position={Position.Right} />
      <b>{end ? "End" : "Start"}</b>{end && outcome && <div style={{ fontSize: 10, color }}>{outcome.text}</div>}{end && running && <div style={{ fontSize: 10, color: "var(--mute)" }}>…</div>}
    </div>
  );
}
const nodeTypes = { session: SessionNode, terminal: TerminalNode };

export default function Canvas() {
  const graph = useStore(s => s.graph)!; const status = useStore(s => s.status);
  const [pos, setPos] = useState<Record<string, { x: number; y: number }>>({});
  useEffect(() => { layoutGraph(graph).then(setPos); }, [graph]);
  const nodes: Node[] = useMemo(() => graph.nodes.map(n => ({ id: n.id, type: n.kind === "session" ? "session" : "terminal", position: pos[n.id] ?? { x: 0, y: 0 }, data: { n }, draggable: false, style: { height: nodeH(n.kind) } })), [graph, pos]);
  const edges: Edge[] = graph.edges.map(e => ({ id: e.id, source: e.from, target: e.to, animated: status[e.to] === "running", label: e.condition, style: { stroke: e.condition ? "var(--warn)" : "var(--mute)", strokeDasharray: e.condition ? "5 4" : undefined }, labelStyle: { fontSize: 10, fill: "var(--warn)" }, labelBgStyle: { fill: "var(--bg)" }, markerEnd: { type: MarkerType.ArrowClosed, color: "var(--mute)" } }));
  return <ReactFlow key={Object.keys(pos).length} nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.3 }} nodesConnectable={false}><Background color="var(--line)" /><Controls showInteractive={false} /></ReactFlow>;
}
