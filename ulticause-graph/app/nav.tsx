"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getApiKey, getUserId } from "./client";

export function Nav() {
  const [userId, setUser] = useState<string | null>(null);
  const [mode, setMode] = useState<{ llmProvider: string } | null>(null);
  const [ownKey, setOwnKey] = useState(false);

  useEffect(() => {
    const sync = () => setUser(getUserId());
    const syncKey = () => setOwnKey(Boolean(getApiKey()));
    sync();
    syncKey();
    window.addEventListener("ulticause-user", sync);
    window.addEventListener("ulticause-key", syncKey);
    fetch("/api/status")
      .then((r) => r.json())
      .then(setMode)
      .catch(() => {});
    return () => {
      window.removeEventListener("ulticause-user", sync);
      window.removeEventListener("ulticause-key", syncKey);
    };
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
      {mode?.llmProvider === "mock" && !ownKey && (
        <span className="badge warn" title="Set ANTHROPIC_API_KEY (or LLM_API_KEY) to get real explanations from Claude.">
          Offline mode: placeholder AI
        </span>
      )}
    </nav>
  );
}
