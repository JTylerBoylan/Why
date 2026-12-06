"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { api, getUserId, KIND_LABEL, setUserId } from "../../client";
import type { LinkedStatement, StatementView } from "../../types";

type View = { statement: StatementView; redirectedFrom: string | null; causes: LinkedStatement[]; effects: LinkedStatement[]; aliases: string[] };

export default function StatementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flagged, setFlagged] = useState<Set<string>>(new Set());

  useEffect(() => {
    api<View>(`/api/statements/${id}`).then(setView).catch((e) => setError((e as Error).message));
  }, [id]);

  async function flag(edgeId: string) {
    const reason = window.prompt("What is wrong with this explanation? (optional)") ?? null;
    if (reason === null) return;
    try {
      const res = await api<{ userId: string; flagCount: number }>(`/api/edges/${edgeId}/flag`, {
        method: "POST",
        body: { userId: getUserId(), reason },
      });
      setUserId(res.userId);
      setFlagged((s) => new Set(s).add(edgeId));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (error) return <main><p className="error">{error}</p></main>;
  if (!view) return <main><p className="muted"><span className="spinner" /> Loading…</p></main>;
  const s = view.statement;

  const linkList = (items: LinkedStatement[], empty: string, showFlag: boolean) =>
    items.length === 0 ? (
      <p className="muted">{empty}</p>
    ) : (
      <ul className="list">
        {items.map((c) => (
          <li key={c.edgeId}>
            <Link href={`/statement/${c.id}`}>{c.text}</Link>
            <div className="row small muted" style={{ marginTop: 4, gap: 8 }}>
              <span className="badge accent">{c.branch ?? "unlabeled"}</span>
              <span>picked {c.pickCount}× · shown {c.proposalCount}×</span>
              {c.closesCycle && <span className="badge root">closes a loop</span>}
              {c.flagCount > 0 && <span>flagged {c.flagCount}×</span>}
              {showFlag && (
                <button className="link small" onClick={() => void flag(c.edgeId)} disabled={flagged.has(c.edgeId)}>
                  {flagged.has(c.edgeId) ? "reported" : "report as wrong"}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    );

  return (
    <main>
      {view.redirectedFrom && <p className="notice">That statement was merged into this one.</p>}
      <div className="card">
        <div className="row small muted">
          {s.domain && <span className="badge">{s.domain}</span>}
          {s.frame && <span className="badge accent">{s.frame}</span>}
          {s.isUlticause && <span className="badge root">Ulticause · {KIND_LABEL[s.ulticauseKind ?? "unknown"]}</span>}
          <span>origin: {s.origin}</span>
        </div>
        <p className={`statement ${s.isUlticause ? "root" : ""}`}>{s.text}</p>
        <div className="row" style={{ marginTop: 10 }}>
          <Link className="button" href={`/play?statement=${s.id}`}>Play from here</Link>
          <Link className="button" href={`/explore?root=${s.id}`}>Show in graph</Link>
        </div>
      </div>

      <h2>Why? (its causes)</h2>
      {linkList(view.causes, s.isUlticause ? "No deeper explanation is known: this is an ulticause." : "No explanations yet.", true)}

      <h2>What it explains (its effects)</h2>
      {linkList(view.effects, "Nothing in the graph is explained by this yet.", false)}

      {view.aliases.length > 0 && (
        <>
          <h2>Other wordings</h2>
          <ul className="small">
            {view.aliases.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
