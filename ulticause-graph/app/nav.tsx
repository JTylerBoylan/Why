"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getUserId } from "./client";

export function Nav() {
  const [userId, setUser] = useState<string | null>(null);
  const [mode, setMode] = useState<{ llmProvider: string } | null>(null);

  useEffect(() => {
    const sync = () => setUser(getUserId());
    sync();
    window.addEventListener("ulticause-user", sync);
    fetch("/api/status")
      .then((r) => r.json())
      .then(setMode)
      .catch(() => {});
    return () => window.removeEventListener("ulticause-user", sync);
  }, []);

  return (
    <nav className="nav">
      <Link href="/" className="brand">
        Ulticause Graph
      </Link>
      <div className="links">
        <Link href="/play">Play</Link>
        <Link href="/explore">Explore</Link>
        {userId && <Link href={`/player/${userId}`}>My fingerprint</Link>}
      </div>
      <div className="spacer" />
      {mode?.llmProvider === "mock" && (
        <span className="badge warn" title="Set ANTHROPIC_API_KEY (or LLM_API_KEY) to get real explanations from Claude.">
          Offline mode: placeholder AI
        </span>
      )}
    </nav>
  );
}
