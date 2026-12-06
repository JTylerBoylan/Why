// Path and neighborhood queries for the statement page and the graph view.
import { eq, sql } from "drizzle-orm";
import { rows, type Db } from "../db/client";
import { statements } from "../db/schema";
import { activeId } from "../dedup";

export type StatementView = {
  id: string;
  text: string;
  domain: string | null;
  frame: string | null;
  isUlticause: boolean;
  ulticauseKind: string | null;
  status: string;
  mergedInto: string | null;
  origin: string;
};

export type LinkedStatement = StatementView & {
  edgeId: string;
  branch: string | null;
  pickCount: number;
  proposalCount: number;
  flagCount: number;
  closesCycle: boolean;
};

const statementColumns = sql`s.id, s.text, s.domain, s.frame, s.is_ulticause as "isUlticause",
  s.ulticause_kind as "ulticauseKind", s.status, s.merged_into as "mergedInto", s.origin`;

const edgeColumns = sql`e.id as "edgeId", e.branch, e.pick_count as "pickCount",
  e.proposal_count as "proposalCount", e.flag_count as "flagCount", e.closes_cycle as "closesCycle"`;

export async function getStatement(db: Db, id: string): Promise<StatementView | null> {
  const [row] = await rows<StatementView>(db, sql`select ${statementColumns} from statements s where s.id = ${id}::uuid`);
  return row ?? null;
}

/** A statement with its causes (what explains it) and effects (what it explains). */
export async function statementWithLinks(db: Db, id: string) {
  const resolved = (await activeId(db, id)) ?? id;
  const statement = await getStatement(db, resolved);
  if (!statement) return null;
  const causes = await rows<LinkedStatement>(
    db,
    sql`select ${statementColumns}, ${edgeColumns}
          from edges e join statements s on s.id = e.cause_id
         where e.effect_id = ${resolved}::uuid
         order by e.pick_count desc, e.proposal_count desc`,
  );
  const effects = await rows<LinkedStatement>(
    db,
    sql`select ${statementColumns}, ${edgeColumns}
          from edges e join statements s on s.id = e.effect_id
         where e.cause_id = ${resolved}::uuid
         order by e.pick_count desc, e.proposal_count desc`,
  );
  const aliases = await rows<{ text: string }>(
    db,
    sql`select text from statement_aliases where statement_id = ${resolved}::uuid order by created_at`,
  );
  return {
    statement,
    redirectedFrom: resolved !== id ? id : null,
    causes,
    effects,
    aliases: aliases.map((a) => a.text),
  };
}

/** Subgraph within `depth` edges of `root`, in both directions. */
export async function subgraph(db: Db, rootId: string, depth: number, { includeProposals = true } = {}) {
  const root = (await activeId(db, rootId)) ?? rootId;
  const minPicks = includeProposals ? 0 : 1;
  const nodes = await rows<StatementView & { distance: number }>(
    db,
    sql`
      with recursive reach(id, distance) as (
        select ${root}::uuid, 0
        union
        select case when e.cause_id = r.id then e.effect_id else e.cause_id end, r.distance + 1
          from reach r
          join edges e on (e.cause_id = r.id or e.effect_id = r.id) and e.pick_count >= ${minPicks}
         where r.distance < ${depth}
      )
      select ${statementColumns}, min(r.distance) as distance
        from reach r join statements s on s.id = r.id
       group by s.id
       order by distance`,
  );
  const ids = nodes.map((n) => n.id);
  const idArray = sql`array[${sql.join(ids.map((i) => sql`${i}`), sql`, `)}]::uuid[]`;
  const graphEdges = ids.length
    ? await rows<{
        id: string;
        causeId: string;
        effectId: string;
        branch: string | null;
        pickCount: number;
        proposalCount: number;
        flagCount: number;
        closesCycle: boolean;
      }>(
        db,
        sql`select e.id, e.cause_id as "causeId", e.effect_id as "effectId", e.branch,
                   e.pick_count as "pickCount", e.proposal_count as "proposalCount",
                   e.flag_count as "flagCount", e.closes_cycle as "closesCycle"
              from edges e
             where e.cause_id = any(${idArray})
               and e.effect_id = any(${idArray})
               and e.pick_count >= ${minPicks}`,
      )
    : [];
  return { root, nodes, edges: graphEdges };
}

export async function randomStartStatement(db: Db): Promise<string | null> {
  // Prefer statements that start chains (nothing they explain) and are not
  // sinks. Skip AI text nobody ever picked: it is a dead end, not a start.
  const [row] = await rows<{ id: string }>(
    db,
    sql`select s.id from statements s
         where s.status = 'active' and not s.is_ulticause
           and not exists (select 1 from edges e where e.cause_id = s.id and e.pick_count > 0)
           and (s.origin <> 'ai' or exists (select 1 from edges e where e.effect_id = s.id and e.pick_count > 0))
         order by random() limit 1`,
  );
  if (row) return row.id;
  const [any] = await db.select({ id: statements.id }).from(statements).where(eq(statements.status, "active")).limit(1);
  return any?.id ?? null;
}
