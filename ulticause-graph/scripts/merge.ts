// Admin merge: npm run merge -- <duplicateId> <survivorId>
// Moves edges and aliases to the survivor and adds pick counts; never deletes.
import { closeDb, getDb } from "../lib/db/client";
import { mergeStatements } from "../lib/graph/merge";

const [duplicateId, survivorId] = process.argv.slice(2);
if (!duplicateId || !survivorId) {
  console.error("usage: npm run merge -- <duplicateId> <survivorId>");
  process.exit(1);
}
const db = await getDb();
const result = await mergeStatements(db, duplicateId, survivorId);
console.log(JSON.stringify(result, null, 2));
await closeDb();
