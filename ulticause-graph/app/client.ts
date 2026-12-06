"use client";
// Browser helpers: the anonymous player id and a JSON fetch wrapper.

const USER_KEY = "ulticause.userId";

export function getUserId(): string | null {
  try {
    return localStorage.getItem(USER_KEY);
  } catch {
    return null;
  }
}

export function setUserId(id: string) {
  try {
    localStorage.setItem(USER_KEY, id);
    window.dispatchEvent(new Event("ulticause-user"));
  } catch {
    // Private mode: the player stays anonymous for this page only.
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ? `${json.error}${json.details ? `: ${json.details}` : ""}` : `request failed (${res.status})`);
  return json as T;
}

export const KIND_LABEL: Record<string, string> = {
  physical_axiom: "Physical axiom",
  logical_truth: "Logical truth",
  theological: "Theological first cause",
  unknown: "Unknown",
};

export const STATUS_LABEL: Record<string, string> = {
  established: "established",
  leading_hypothesis: "leading hypothesis",
  contested: "contested",
};
