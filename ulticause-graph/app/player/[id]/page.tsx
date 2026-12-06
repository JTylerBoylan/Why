"use client";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { api, KIND_LABEL } from "../../client";

type Fingerprint = {
  userId: string;
  handle: string | null;
  picks: number;
  sessions: number;
  finishedSessions: number;
  averageDepth: number;
  branchShare: { branch: string; picks: number; share: number }[];
  domainShare: { domain: string; picks: number; share: number }[];
  ulticauses: { kind: string; count: number }[];
  ulticauseStatements: { id: string; text: string; kind: string | null; count: number }[];
  framedShare: number;
  fromGraphShare: number;
  endReasons: { reason: string; count: number }[];
};

const pct = (x: number) => `${Math.round(x * 100)}%`;

function Bars({ items }: { items: { label: string; share: number; count: number }[] }) {
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {items.map((i) => (
        <div key={i.label}>
          <div className="row small" style={{ justifyContent: "space-between" }}>
            <span>{i.label}</span>
            <span className="muted">
              {pct(i.share)} · {i.count}
            </span>
          </div>
          <div className="bar">
            <span style={{ width: pct(i.share) }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [f, setF] = useState<Fingerprint | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Fingerprint>(`/api/users/${id}/fingerprint`).then(setF).catch((e) => setError((e as Error).message));
  }, [id]);

  if (error) return <main><p className="error">{error}</p></main>;
  if (!f) return <main><p className="muted"><span className="spinner" /> Loading…</p></main>;

  return (
    <main>
      <div className="muted small">Explanatory fingerprint</div>
      <h1>{f.handle ?? "Anonymous player"}</h1>
      {f.picks === 0 ? (
        <p className="muted">
          No picks yet. <Link href="/play">Play a chain</Link> and your habits of explanation will show up here.
        </p>
      ) : (
        <>
          <div className="stats">
            <div className="stat"><div className="v">{f.picks}</div><div className="k">picks</div></div>
            <div className="stat"><div className="v">{f.sessions}</div><div className="k">chains played</div></div>
            <div className="stat"><div className="v">{f.averageDepth.toFixed(1)}</div><div className="k">average depth</div></div>
            <div className="stat"><div className="v">{pct(f.framedShare)}</div><div className="k">belief-framed picks</div></div>
            <div className="stat"><div className="v">{pct(f.fromGraphShare)}</div><div className="k">picks others made first</div></div>
          </div>

          <h2>Branches you pick</h2>
          <Bars items={f.branchShare.map((b) => ({ label: b.branch, share: b.share, count: b.picks }))} />

          <h2>Fields your explanations come from</h2>
          <Bars items={f.domainShare.map((d) => ({ label: d.domain, share: d.share, count: d.picks }))} />

          <h2>Ulticauses reached</h2>
          {f.ulticauses.length === 0 ? (
            <p className="muted">None yet: your chains ended before reaching a root.</p>
          ) : (
            <>
              <div className="row">
                {f.ulticauses.map((u) => (
                  <span key={u.kind} className="badge root">
                    {KIND_LABEL[u.kind] ?? u.kind} × {u.count}
                  </span>
                ))}
              </div>
              <ul className="list small" style={{ marginTop: 10 }}>
                {f.ulticauseStatements.map((u) => (
                  <li key={u.id}>
                    <Link href={`/statement/${u.id}`}>{u.text}</Link>
                    {u.count > 1 && <span className="muted"> × {u.count}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}

          <h2>How your chains ended</h2>
          <div className="row">
            {f.endReasons.map((r) => (
              <span key={r.reason} className="badge">
                {r.reason}: {r.count}
              </span>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
