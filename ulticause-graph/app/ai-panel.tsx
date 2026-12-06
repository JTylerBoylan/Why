"use client";
import { useState } from "react";
import { getApiKey, setApiKey } from "./client";
import type { AiStatus } from "./types";

/**
 * Where fresh explanations come from (free turns, or the player's own key),
 * and a form to add or remove the player's Anthropic key.
 */
export function AiPanel({ status, startOpen = false }: { status: AiStatus | null; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [key, setKey] = useState("");
  const [remember, setRemember] = useState(false);
  const hasKey = Boolean(getApiKey());

  let line: string;
  if (hasKey || status?.source === "player") line = "Fresh explanations use your Anthropic key.";
  else if (!status) line = "";
  else if (status.source === "off") line = "Today's free AI turns are used up. Explanations already in the graph still work.";
  else if (status.source === "mock") line = "Offline mode: AI explanations are placeholders.";
  else line = `${status.freeTurnsLeft} of ${status.freeTurnsPerDay} free AI turns left today.`;

  return (
    <div className="ai-panel small">
      <div className="row">
        <span className="muted">{line}</span>
        {hasKey ? (
          <button type="button" className="ghost small" onClick={() => setApiKey(null)}>
            Remove my key
          </button>
        ) : (
          !open && (
            <button type="button" className="ghost small" onClick={() => setOpen(true)}>
              Use my own Anthropic key
            </button>
          )
        )}
      </div>
      {open && !hasKey && (
        <form
          className="card"
          style={{ marginTop: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!key.trim()) return;
            setApiKey(key.trim(), remember);
            setKey("");
            setOpen(false);
          }}
        >
          <label htmlFor="anthropic-key" className="muted">
            Anthropic API key (from{" "}
            <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">
              the Claude Console
            </a>
            ). Your turns are billed to your account.
          </label>
          <div className="row" style={{ marginTop: 6, flexWrap: "nowrap" }}>
            <input
              id="anthropic-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="sk-ant-…"
            />
            <button className="primary" type="submit" disabled={!key.trim()}>
              Use key
            </button>
            <button type="button" className="ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
          <label className="row" style={{ marginTop: 8, gap: 6 }}>
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Remember on this device
          </label>
          <p className="muted" style={{ margin: "8px 0 0" }}>
            The key stays in this browser and is sent only with your requests to this site. The server uses it for
            that request and never stores or logs it. Without “remember”, it is forgotten when you close the tab.
          </p>
        </form>
      )}
    </div>
  );
}
