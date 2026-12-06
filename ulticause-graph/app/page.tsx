import Link from "next/link";

export default function Home() {
  return (
    <main>
      <h1>Every “Why?” ends somewhere.</h1>
      <p>
        State something (“The sky is blue”), ask why, and pick the explanation you like best. Keep asking until no deeper
        reason is known. That last statement is an <strong>ulticause</strong>: a physical axiom, a logical truth, a
        theological first cause, or simply unknown.
      </p>
      <p className="muted">
        Every answer anyone picks is saved into one shared graph of explanations. Over time it shows how everyday facts
        drain into a few roots, and which routes different people prefer.
      </p>
      <div className="row" style={{ marginTop: 20 }}>
        <Link className="button" href="/play" style={{ background: "var(--accent)", color: "#fff", borderColor: "var(--accent)" }}>
          Start playing
        </Link>
        <Link className="button" href="/explore">
          Explore the graph
        </Link>
      </div>
      <h2>How a turn works</h2>
      <ol>
        <li>You see a statement.</li>
        <li>Explanations already in the graph come first, with how often players picked them; an AI adds up to five fresh ones, each labelled with its branch (physics, evolution, society, religion…).</li>
        <li>Your pick becomes an edge in the graph and the next statement to question.</li>
        <li>When there is no deeper reason, the chain ends with a summary: your path, the root you reached, and the branches you didn’t take.</li>
      </ol>
    </main>
  );
}
