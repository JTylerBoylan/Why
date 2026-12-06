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

// A player's own Anthropic key. Kept in this browser only (sessionStorage, or
// localStorage when they choose "remember"), and sent only to this site's API.
const KEY_KEY = "ulticause.anthropicKey";

export function getApiKey(): string | null {
  try {
    return sessionStorage.getItem(KEY_KEY) ?? localStorage.getItem(KEY_KEY);
  } catch {
    return null;
  }
}

export function setApiKey(key: string | null, remember = false) {
  try {
    sessionStorage.removeItem(KEY_KEY);
    localStorage.removeItem(KEY_KEY);
    if (key) (remember ? localStorage : sessionStorage).setItem(KEY_KEY, key);
  } catch {
    // Storage blocked: the key cannot be kept.
  }
  window.dispatchEvent(new Event("ulticause-key"));
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) headers["content-type"] = "application/json";
  const key = getApiKey();
  if (key) headers["x-anthropic-key"] = key;
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    headers,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = json.error ? `${json.error}${json.details ? `: ${json.details}` : ""}` : `request failed (${res.status})`;
    throw new ApiError(message, res.status, json.code ?? null);
  }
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
