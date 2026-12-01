// Phase A: the new permission architecture must not change any existing role's access.
import { fresh } from "./lib.mjs";
import { LEGACY_KEYS, people, seed } from "./phase-a.shared.mjs";

const NEW_FIRST = "20261202100000";
let passed = 0;
const check = (c, name) => { if (!c) throw new Error("FAILED: " + name); passed++; };
const p = people();

async function matrix(db, ctx, keys) {
  const out = {};
  for (const [who, id] of Object.entries(p)) {
    await ctx.as(id);
    for (const org of ["orgA", "orgB"]) {
      for (const key of keys) {
        out[`${who}|${org}|${key}`] = (await db.query("select public.has_permission($1,$2) as ok", [ctx[org], key])).rows[0].ok;
      }
    }
  }
  await ctx.as(null);
  return out;
}

// Same fixture ids in a baseline (pre-change) database and the upgraded database.
const dbOld = await fresh({ before: NEW_FIRST });
const ctxOld = await seed(dbOld, p);
const oldMatrix = await matrix(dbOld, ctxOld, LEGACY_KEYS);

const dbNew = await fresh();
const ctxNew = await seed(dbNew, p);
// Organization ids differ between databases, so compare by label.
const newMatrix = await matrix(dbNew, ctxNew, LEGACY_KEYS);
check(Object.keys(oldMatrix).length === Object.keys(newMatrix).length && Object.keys(oldMatrix).length > 100, "matrix has full coverage");
let mismatches = Object.keys(oldMatrix).filter(k => oldMatrix[k] !== newMatrix[k]);
check(mismatches.length === 0, "legacy role grants unchanged: " + mismatches.join(", "));
check(newMatrix["owner|orgA|staff.write"] === true && newMatrix["manager|orgA|staff.write"] === false, "owner-only staff.write preserved");
check(newMatrix["owner|orgB|pos.sell"] === false && newMatrix["owner|orgA|pos.sell"] === true, "no cross-tenant access");
check(newMatrix["outsider|orgA|sales.read"] === false, "non-member denied");
console.log(`permissions: ${passed} checks passed (${Object.keys(newMatrix).length} role/key combinations identical to baseline)`);
await dbOld.close(); await dbNew.close();
