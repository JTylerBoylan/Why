"use client";
import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, KIND_LABEL } from "../client";
import type { StatementView } from "../types";

type SearchResult = { id: string; text: string; isUlticause: boolean; ulticauseKind: string | null; similarity: number | null; textMatch: boolean };
type GraphEdge = { id: string; causeId: string; effectId: string; branch: string | null; pickCount: number; proposalCount: number; flagCount: number; closesCycle: boolean };
type Graph = { root: string; nodes: (StatementView & { distance: number })[]; edges: GraphEdge[] };

export default function ExplorePage() {
  return (
    <Suspense fallback={<main className="wide" />}>
      <Explore />
    </Suspense>
  );
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function Explore() {
  const params = useSearchParams();
  const router = useRouter();
  const root = params.get("root");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [depth, setDepth] = useState(3);
  const [showProposals, setShowProposals] = useState(false);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const container = useRef<HTMLDivElement>(null);

  // Default view: the first starting statement found.
  useEffect(() => {
    if (root) return;
    api<{ results: SearchResult[] }>(`/api/statements/search?q=${encodeURIComponent("People wear clothes")}`)
      .then((r) => r.results[0] && router.replace(`/explore?root=${r.results[0].id}`))
      .catch(() => {});
  }, [root, router]);

  useEffect(() => {
    if (!root) return;
    setError(null);
    api<Graph>(`/api/graph?root=${root}&depth=${depth}&proposals=${showProposals ? 1 : 0}`)
      .then((g) => {
        setGraph(g);
        setSelected(g.root);
      })
      .catch((e) => setError((e as Error).message));
  }, [root, depth, showProposals]);

  useEffect(() => {
    if (!graph || !container.current) return;
    let destroyed = false;
    let cy: { destroy: () => void } | null = null;
    void import("cytoscape").then(({ default: cytoscape }) => {
      if (destroyed || !container.current) return;
      const text = cssVar("--text");
      const muted = cssVar("--muted");
      const accent = cssVar("--accent");
      const rootColor = cssVar("--root");
      const surface = cssVar("--surface-2");
      const border = cssVar("--border");
      const instance = cytoscape({
        container: container.current,
        elements: [
          ...graph.nodes.map((n) => ({
            data: { id: n.id, label: n.text.length > 70 ? n.text.slice(0, 68) + "…" : n.text },
            classes: [n.isUlticause ? "root" : "", n.id === graph.root ? "focus" : ""].join(" "),
          })),
          ...graph.edges.map((e) => ({
            // Drawn from effect down to cause, so reading top to bottom follows "Why?".
            data: { id: e.id, source: e.effectId, target: e.causeId, label: e.branch ?? "", picks: e.pickCount },
            classes: [e.pickCount === 0 ? "proposal" : "", e.closesCycle ? "cycle" : ""].join(" "),
          })),
        ],
        style: [
          {
            selector: "node",
            style: {
              label: "data(label)",
              "text-wrap": "wrap",
              "text-max-width": "160px",
              "font-size": 11,
              color: text,
              "text-valign": "bottom",
              "text-margin-y": 4,
              "background-color": surface,
              "border-width": 2,
              "border-color": muted,
              width: 18,
              height: 18,
            },
          },
          { selector: "node.root", style: { "background-color": rootColor, "border-color": rootColor, shape: "diamond", width: 24, height: 24 } },
          { selector: "node.focus", style: { "border-color": accent, "border-width": 4 } },
          { selector: "node:selected", style: { "border-color": accent, "border-width": 4 } },
          {
            selector: "edge",
            style: {
              width: "mapData(picks, 0, 10, 1.5, 6)",
              "line-color": border,
              "target-arrow-color": border,
              "target-arrow-shape": "triangle",
              "curve-style": "bezier",
              label: "data(label)",
              "font-size": 9,
              color: muted,
              "text-rotation": "autorotate",
              "text-background-color": cssVar("--surface"),
              "text-background-opacity": 1,
            },
          },
          { selector: "edge.proposal", style: { "line-style": "dashed", width: 1 } },
          { selector: "edge.cycle", style: { "line-color": rootColor, "target-arrow-color": rootColor } },
        ],
        layout: { name: "breadthfirst", directed: true, roots: [graph.root], spacingFactor: 1.1, padding: 20 } as never,
        wheelSensitivity: 0.3,
      });
      instance.on("tap", "node", (evt) => setSelected(evt.target.id()));
      instance.on("dbltap", "node", (evt) => router.push(`/explore?root=${evt.target.id()}`));
      cy = instance;
    });
    return () => {
      destroyed = true;
      cy?.destroy();
    };
  }, [graph, router]);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    try {
      const r = await api<{ results: SearchResult[] }>(`/api/statements/search?q=${encodeURIComponent(q)}`);
      setResults(r.results);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const node = graph?.nodes.find((n) => n.id === selected);
  const causes = graph?.edges.filter((e) => e.effectId === selected) ?? [];
  const textOf = (id: string) => graph?.nodes.find((n) => n.id === id)?.text ?? "";

  return (
    <main className="wide">
      <h1>Explore the graph</h1>
      <div className="explore">
        <aside>
          <form onSubmit={search} className="row" style={{ flexWrap: "nowrap" }}>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search statements" aria-label="Search statements" />
            <button type="submit">Search</button>
          </form>
          {results && (
            <ul className="list small" style={{ marginTop: 10 }}>
              {results.length === 0 && <li className="muted">No matches.</li>}
              {results.map((r) => (
                <li key={r.id}>
                  <Link href={`/explore?root=${r.id}`} onClick={() => setResults(null)}>
                    {r.text}
                  </Link>
                  <div className="muted">
                    {r.textMatch ? "text match" : `similarity ${(r.similarity ?? 0).toFixed(2)}`}
                    {r.isUlticause && ` · ulticause`}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="row small" style={{ marginTop: 14 }}>
            <label>
              Depth{" "}
              <select value={depth} onChange={(e) => setDepth(Number(e.target.value))}>
                {[1, 2, 3, 4, 6, 8].map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <label>
              <input type="checkbox" checked={showProposals} onChange={(e) => setShowProposals(e.target.checked)} /> show unpicked proposals
            </label>
          </div>

          {node && (
            <div className="card" style={{ marginTop: 14 }}>
              <div className="muted small">Selected</div>
              <p style={{ fontFamily: "var(--serif)", fontSize: 19, margin: "4px 0 8px" }}>{node.text}</p>
              {node.isUlticause && <span className="badge root">Ulticause · {KIND_LABEL[node.ulticauseKind ?? "unknown"]}</span>}
              {causes.length > 0 && (
                <>
                  <div className="muted small" style={{ marginTop: 10 }}>Why? ({causes.length})</div>
                  <ul className="small" style={{ paddingLeft: 18, margin: "4px 0" }}>
                    {causes.map((c) => (
                      <li key={c.id}>
                        {textOf(c.causeId)} <span className="muted">· {c.branch} · {c.pickCount} picks</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <div className="row small" style={{ marginTop: 10 }}>
                <Link href={`/statement/${node.id}`}>Details</Link>
                <Link href={`/explore?root=${node.id}`}>Center here</Link>
                <Link href={`/play?statement=${node.id}`}>Play from here</Link>
              </div>
            </div>
          )}
          <div className="legend">
            <span><span className="dot" style={{ background: "var(--root)" }} />ulticause</span>
            <span>arrows point from a statement to its explanation; thicker = picked more</span>
            <span>dashed = proposed, never picked</span>
            <span>double-click a node to center it</span>
          </div>
        </aside>
        <div>
          {error && <p className="error">{error}</p>}
          <div ref={container} className="graph" aria-label="Graph of explanations" />
        </div>
      </div>
    </main>
  );
}
