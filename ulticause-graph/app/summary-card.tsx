"use client";
import Link from "next/link";
import { KIND_LABEL } from "./client";
import type { ChainSummary } from "./types";

const END_TEXT: Record<string, string> = {
  ulticause: "Reached an ulticause",
  loop: "The chain looped back on itself",
  quit: "Stopped before the bottom",
};

export function SummaryCard({ summary, onPlayAgain }: { summary: ChainSummary; onPlayAgain?: () => void }) {
  const last = summary.path[summary.path.length - 1];
  const notTaken = summary.branchesNotTaken;
  const byStep = new Map<number, typeof notTaken>();
  for (const b of notTaken) byStep.set(b.step, [...(byStep.get(b.step) ?? []), b]);

  return (
    <section className="card summary" aria-label="Chain summary">
      <div className="muted small">{END_TEXT[summary.endReason ?? ""] ?? "Chain so far"}</div>
      {summary.ulticause ? (
        <>
          <p className="statement root">{summary.ulticause.text}</p>
          <span className="badge root">{KIND_LABEL[summary.ulticause.ulticauseKind ?? "unknown"]}</span>
        </>
      ) : (
        <p className="statement">{last.text}</p>
      )}

      <div className="stats">
        <div className="stat">
          <div className="v">{summary.depth}</div>
          <div className="k">depth (whys asked)</div>
        </div>
        <div className="stat">
          <div className="v">{new Set(summary.branchesTaken).size}</div>
          <div className="k">branches used</div>
        </div>
        <div className="stat">
          <div className="v">{notTaken.length}</div>
          <div className="k">branches not taken</div>
        </div>
      </div>

      <h3>Path</h3>
      <ol className="chain">
        {summary.path.map((s, i) => (
          <li key={`${s.id}-${i}`} className={i === summary.path.length - 1 && summary.ulticause ? "root" : ""}>
            {i > 0 && <div className="why">why? · {s.branch}</div>}
            <Link href={`/statement/${s.id}`}>{s.text}</Link>
            {i === 0 && <span className="muted small"> (start)</span>}
          </li>
        ))}
      </ol>

      {notTaken.length > 0 && (
        <>
          <h3>Branches not taken</h3>
          {[...byStep.entries()].map(([step, items]) => (
            <div key={step} style={{ marginBottom: 10 }}>
              <div className="muted small">Why #{step}: {items[0].statementText}</div>
              <ul className="small" style={{ margin: "4px 0", paddingLeft: 20 }}>
                {items.map((b, i) => (
                  <li key={i}>
                    <span className="badge">{b.branch}</span> {b.text}
                    {b.pickCount > 0 && <span className="muted"> · picked {b.pickCount}×</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}

      <div className="row" style={{ marginTop: 16 }}>
        {onPlayAgain && (
          <button className="primary" onClick={onPlayAgain}>
            Play another chain
          </button>
        )}
        <Link className="button" href={`/explore?root=${summary.start.id}`}>
          See it in the graph
        </Link>
        <Link className="button" href={`/player/${summary.userId}`}>
          My fingerprint
        </Link>
      </div>
    </section>
  );
}
