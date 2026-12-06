// A player's explanatory fingerprint, computed from the raw turns record.
import { sql } from "drizzle-orm";
import { rows, type Db } from "./db/client";

export type Fingerprint = {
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

export async function fingerprint(db: Db, userId: string): Promise<Fingerprint | null> {
  const [user] = await rows<{ id: string; handle: string | null }>(
    db,
    sql`select id, handle from users where id = ${userId}::uuid`,
  );
  if (!user) return null;

  const chosen = await rows<{ branch: string; domain: string | null; frame: string | null; source: string }>(
    db,
    sql`select o->>'branch' as branch, o->>'domain' as domain, o->>'frame' as frame, o->>'source' as source
          from turns t
          join sessions s on s.id = t.session_id
          cross join lateral jsonb_array_elements(t.offered) o
         where s.user_id = ${userId}::uuid
           and t.chosen_edge_id is not null
           and (o->>'chosen')::boolean is true`,
  );
  const picks = chosen.length;

  const share = (key: (r: (typeof chosen)[number]) => string) => {
    const counts = new Map<string, number>();
    for (const r of chosen) counts.set(key(r), (counts.get(key(r)) ?? 0) + 1);
    return [...counts.entries()]
      .map(([k, n]) => ({ k, n, share: picks ? n / picks : 0 }))
      .sort((a, b) => b.n - a.n || a.k.localeCompare(b.k));
  };

  const depths = await rows<{ session_id: string; depth: number; end_reason: string | null }>(
    db,
    sql`select s.id as session_id, s.end_reason,
               (select count(*) from turns t where t.session_id = s.id and t.chosen_edge_id is not null)::int as depth
          from sessions s where s.user_id = ${userId}::uuid`,
  );
  const finished = depths.filter((d) => d.end_reason !== null);
  const avgOver = finished.length ? finished : depths;

  // The statement each ulticause-ended session stopped on.
  const ends = await rows<{ id: string; text: string; kind: string | null }>(
    db,
    sql`select st.id, st.text, st.ulticause_kind as kind
          from sessions s
          join lateral (
            select coalesce(
              (select (o->>'nextStatementId')::uuid
                 from turns t cross join lateral jsonb_array_elements(t.offered) o
                where t.session_id = s.id and (o->>'chosen')::boolean is true
                order by t.step desc limit 1),
              s.start_statement_id) as end_id
          ) e on true
          join statements st on st.id = e.end_id
         where s.user_id = ${userId}::uuid and s.end_reason = 'ulticause'`,
  );
  const byStatement = new Map<string, { id: string; text: string; kind: string | null; count: number }>();
  const byKind = new Map<string, number>();
  for (const e of ends) {
    const entry = byStatement.get(e.id) ?? { ...e, count: 0 };
    entry.count++;
    byStatement.set(e.id, entry);
    const kind = e.kind ?? "unknown";
    byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
  }

  const reasons = new Map<string, number>();
  for (const d of depths) {
    const r = d.end_reason ?? "in progress";
    reasons.set(r, (reasons.get(r) ?? 0) + 1);
  }

  return {
    userId: user.id,
    handle: user.handle,
    picks,
    sessions: depths.length,
    finishedSessions: finished.length,
    averageDepth: avgOver.length ? avgOver.reduce((s, d) => s + d.depth, 0) / avgOver.length : 0,
    branchShare: share((r) => r.branch || "unlabeled").map(({ k, n, share }) => ({ branch: k, picks: n, share })),
    domainShare: share((r) => r.domain || "unknown").map(({ k, n, share }) => ({ domain: k, picks: n, share })),
    ulticauses: [...byKind.entries()].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count),
    ulticauseStatements: [...byStatement.values()].sort((a, b) => b.count - a.count),
    framedShare: picks ? chosen.filter((r) => r.frame).length / picks : 0,
    fromGraphShare: picks ? chosen.filter((r) => r.source === "graph").length / picks : 0,
    endReasons: [...reasons.entries()].map(([reason, count]) => ({ reason, count })),
  };
}
