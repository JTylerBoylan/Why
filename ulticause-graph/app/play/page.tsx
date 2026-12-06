"use client";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AiPanel } from "../ai-panel";
import { api, getUserId, KIND_LABEL, setUserId, STATUS_LABEL } from "../client";
import { SummaryCard } from "../summary-card";
import type { AiStatus, Candidate, CandidatesResponse, ChainSummary, PickResponse, StatementView } from "../types";

type Phase = "start" | "thinking" | "choosing" | "saving" | "ended";

const STARTERS = ["The sky is blue.", "People wear clothes.", "People get tired at night.", "Stealing is wrong."];

export default function PlayPage() {
  return (
    <Suspense fallback={<main />}>
      <Play />
    </Suspense>
  );
}

function Play() {
  const params = useSearchParams();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("start");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [current, setCurrent] = useState<StatementView | null>(null);
  const [chain, setChain] = useState<{ statement: StatementView; branch: string | null }[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [modelSaysNoDeeper, setModelSaysNoDeeper] = useState(false);
  const [summary, setSummary] = useState<ChainSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [aiUnavailable, setAiUnavailable] = useState(false);
  const startedFromParam = useRef(false);

  // Free turns left / own key: refreshed on load and whenever the key changes.
  useEffect(() => {
    const refresh = () => {
      const userId = getUserId();
      api<AiStatus>(`/api/ai${userId ? `?userId=${userId}` : ""}`)
        .then(setAi)
        .catch(() => setAi(null));
    };
    refresh();
    window.addEventListener("ulticause-key", refresh);
    return () => window.removeEventListener("ulticause-key", refresh);
  }, []);

  const fetchCandidates = useCallback(async (id: string) => {
    setPhase("thinking");
    setError(null);
    try {
      const res = await api<CandidatesResponse>(`/api/sessions/${id}/candidates`, { method: "POST" });
      if (res.noDeeper) {
        setSummary(res.summary);
        setPhase("ended");
        return;
      }
      setCandidates(res.candidates);
      setModelSaysNoDeeper(Boolean(res.modelSaysNoDeeper));
      setAiUnavailable(res.aiUnavailable);
      setAi(res.ai);
      setPhase("choosing");
    } catch (e) {
      setError((e as Error).message);
      setPhase("choosing");
      setCandidates([]);
    }
  }, []);

  const start = useCallback(
    async (body: { text?: string; statementId?: string; random?: boolean }) => {
      setError(null);
      setPhase("thinking");
      try {
        const res = await api<{ sessionId: string; userId: string; statement: StatementView }>("/api/sessions", {
          method: "POST",
          body: { ...body, userId: getUserId() },
        });
        setUserId(res.userId);
        setSessionId(res.sessionId);
        setCurrent(res.statement);
        setChain([{ statement: res.statement, branch: null }]);
        setSummary(null);
        await fetchCandidates(res.sessionId);
      } catch (e) {
        setError((e as Error).message);
        setPhase("start");
      }
    },
    [fetchCandidates],
  );

  useEffect(() => {
    const statementId = params.get("statement");
    if (statementId && !startedFromParam.current) {
      startedFromParam.current = true;
      void start({ statementId });
    }
  }, [params, start]);

  async function choose(c: Candidate) {
    if (!sessionId) return;
    setPhase("saving");
    setError(null);
    try {
      const res = await api<PickResponse>(`/api/sessions/${sessionId}/pick`, { method: "POST", body: { index: c.index } });
      setChain((prev) => [...prev, { statement: res.nextStatement, branch: c.branch }]);
      setCurrent(res.nextStatement);
      if (res.ended) {
        setSummary(res.summary);
        setPhase("ended");
        return;
      }
      await fetchCandidates(sessionId);
    } catch (e) {
      setError((e as Error).message);
      setPhase("choosing");
    }
  }

  async function end(reason: "ulticause" | "quit") {
    if (!sessionId) return;
    setPhase("saving");
    try {
      const res = await api<{ summary: ChainSummary }>(`/api/sessions/${sessionId}/end`, { method: "POST", body: { reason } });
      setSummary(res.summary);
      setPhase("ended");
    } catch (e) {
      setError((e as Error).message);
      setPhase("choosing");
    }
  }

  function reset() {
    setPhase("start");
    setSessionId(null);
    setCurrent(null);
    setChain([]);
    setCandidates([]);
    setSummary(null);
    setTyped("");
    router.replace("/play");
  }

  if (phase === "start") {
    return (
      <main>
        <h1>Ask “Why?” until there is no deeper answer</h1>
        <p className="muted">
          Start from any statement. Each turn, pick the explanation you find best. Your picks join a shared graph of
          explanations, and the chain ends when nobody knows a deeper reason: an <em>ulticause</em>.
        </p>
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) void start({ text: typed });
          }}
        >
          <label htmlFor="start" className="small muted">
            Your starting statement
          </label>
          <div className="row" style={{ marginTop: 6, flexWrap: "nowrap" }}>
            <input id="start" type="text" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="e.g. The sky is blue." maxLength={300} />
            <button className="primary" type="submit" disabled={!typed.trim()}>
              Why?
            </button>
          </div>
          <div className="row small" style={{ marginTop: 12 }}>
            <span className="muted">Or try:</span>
            {STARTERS.map((s) => (
              <button key={s} type="button" className="ghost small" onClick={() => void start({ text: s })}>
                {s}
              </button>
            ))}
            <button type="button" className="ghost small" onClick={() => void start({ random: true })}>
              Random statement
            </button>
          </div>
        </form>
        {error && <p className="error">{error}</p>}
        <AiPanel status={ai} />
      </main>
    );
  }

  const busy = phase === "thinking" || phase === "saving";
  return (
    <main>
      {chain.length > 1 && phase !== "ended" && (
        <ol className="chain small" aria-label="Your chain so far" style={{ marginBottom: 16 }}>
          {chain.slice(0, -1).map((c, i) => (
            <li key={i}>
              {i > 0 && <div className="why">why? · {c.branch}</div>}
              <span className="muted">{c.statement.text}</span>
            </li>
          ))}
        </ol>
      )}

      {phase === "ended" && summary ? (
        <SummaryCard summary={summary} onPlayAgain={reset} />
      ) : (
        <>
          <div className="card">
            <div className="muted small">
              {chain.length > 1 ? `Why #${chain.length}` : "Starting statement"}
              {current?.frame && <span className="badge accent" style={{ marginLeft: 8 }}>{current.frame}</span>}
            </div>
            <p className="statement">{current?.text}</p>
            <div className="muted">Why is this true? Pick the explanation you find best. Cards marked ⊥ lead to a root fastest.</div>
          </div>

          {phase === "thinking" && (
            <p className="muted" role="status">
              <span className="spinner" /> Finding explanations…
            </p>
          )}
          {error && <p className="error">{error}</p>}
          {aiUnavailable && phase === "choosing" && (
            <p className="notice">
              {candidates.length
                ? "Today's free AI turns are used up, so these explanations come from the graph. Add your own Anthropic key below for fresh ones."
                : "Nobody has explained this yet, and today's free AI turns are used up. Add your own Anthropic key below and try again, or choose “No deeper reason” or “Stop here”."}
            </p>
          )}
          {modelSaysNoDeeper && phase === "choosing" && (
            <p className="notice">The AI knows no deeper explanation. These come from other players; or choose “No deeper reason”.</p>
          )}

          {phase !== "thinking" && candidates.length > 0 && (
            <div className="candidates">
              {candidates.map((c) => (
                <button key={c.index} className="candidate" disabled={busy} onClick={() => void choose(c)}>
                  <span className="text">{c.text}</span>
                  <span className="meta">
                    <span className="badge accent">{c.branch}</span>
                    {c.rootKind ? (
                      <span className="badge root" title="Picking this ends the chain at a root.">
                        ⊥ root principle · {KIND_LABEL[c.rootKind] ?? c.rootKind}
                      </span>
                    ) : c.stepsToRoot !== null ? (
                      <span className="badge root" title="Other players reached a root from here in this many more whys.">
                        {c.stepsToRoot === 0 ? "⊥ a root" : `⊥ ${c.stepsToRoot} ${c.stepsToRoot === 1 ? "step" : "steps"} to a root`}
                      </span>
                    ) : null}
                    {c.status && <span className="badge">{STATUS_LABEL[c.status]}</span>}
                    {c.frame && <span className="badge">{c.frame}</span>}
                    {c.inGraph ? (
                      <span>{c.pickCount > 0 ? `already in the graph, picked ${c.pickCount} ${c.pickCount === 1 ? "time" : "times"}` : "already in the graph"}</span>
                    ) : (
                      <span>new explanation</span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="row" style={{ marginTop: 8 }}>
            {(error || aiUnavailable) && phase === "choosing" && candidates.length === 0 && sessionId && (
              <button className="primary" onClick={() => void fetchCandidates(sessionId)}>
                Try again
              </button>
            )}
            <button disabled={busy} onClick={() => void end("ulticause")} title="End the chain here: this statement is an ulticause.">
              No deeper reason
            </button>
            <button className="ghost" disabled={busy} onClick={() => void end("quit")}>
              Stop here
            </button>
            {phase === "saving" && <span className="spinner" aria-label="Saving" />}
          </div>
          <AiPanel key={aiUnavailable && candidates.length === 0 ? "open" : "closed"} status={ai} startOpen={aiUnavailable && candidates.length === 0} />
        </>
      )}
    </main>
  );
}
