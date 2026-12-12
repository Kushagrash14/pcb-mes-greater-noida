import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../DB/config/mysql.config.js";
import { updateProductionOrderRoute } from "../controller/productionOrderRoute.controller.js";

async function runRoute(lineIds, scanned = false, status = "RUNNING", factoryMatch = true) {
  const mutations = [];
  let committed = false;
  let rolledBack = false;
  const original = pool.getConnection;
  pool.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => { committed = true; },
    rollback: async () => { rolledBack = true; },
    release: () => {},
    query: async (sql, params) => {
      if (sql.includes("JOIN users")) return [factoryMatch ? [{ id: 9, product_id: 4, factory_id: 1, status }] : []];
      if (sql.includes("FROM product_stage_flow")) return [[{ line_id: 1, stage_id: 11 }, { line_id: 2, stage_id: 22 }, { line_id: 3, stage_id: 33 }]];
      if (sql.includes("SELECT pos.*")) return [[{ stage_id: 11, sequence_order: 1, next_expected_sequence: scanned ? 8 : 1, status: status === "PLANNED" ? "PENDING" : "RUNNING" }]];
      if (sql.includes("FROM scan_history")) return [scanned ? [{ stage_id: 11 }] : []];
      mutations.push({ sql, params });
      return [{}];
    },
  });
  const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; } };
  try {
    await updateProductionOrderRoute({ params: { id: 9 }, user: { id: 7 }, body: { lineIds } }, response);
  } finally { pool.getConnection = original; }
  return { response, mutations, committed, rolledBack };
}

test("append MI and AI to running order while preserving scanned SMT counters", async () => {
  const result = await runRoute([1, 2, 3], true);
  assert.equal(result.committed, true);
  assert.deepEqual(result.mutations[0].params, [9, 1]);
  assert.deepEqual(result.mutations[1].params[0], [[9, 22, 2, 1, "RUNNING"], [9, 33, 3, 1, "RUNNING"]]);
});
test("scanned stages cannot be removed or reordered", async () => {
  for (const ids of [[2, 1, 3], [2, 3]]) {
    const result = await runRoute(ids, true);
    assert.equal(result.response.statusCode, 400);
    assert.equal(result.rolledBack, true);
    assert.equal(result.mutations.length, 0);
  }
});
test("unstarted order can change starting line", async () => {
  const result = await runRoute([3, 2, 1], false, "PLANNED");
  assert.equal(result.committed, true);
  assert.deepEqual(result.mutations[1].params[0].map(row => row[1]), [33, 22, 11]);
  assert.deepEqual(result.mutations[2].params, [3, 9]);
});
test("invalid routes, inactive lines, terminal orders and cross factory access are rejected", async () => {
  for (const [ids, status, factoryMatch, code] of [
    [[], "RUNNING", true, 400], [[1, 1], "RUNNING", true, 400],
    [["1"], "RUNNING", true, 400], [[99], "RUNNING", true, 400],
    [[1], "CANCELLED", true, 400], [[1], "COMPLETED", true, 400],
    [[1], "RUNNING", false, 404],
  ]) {
    const result = await runRoute(ids, false, status, factoryMatch);
    assert.equal(result.response.statusCode, code);
    assert.equal(result.mutations.length, 0);
  }
});

test("running order without scans can reorder upcoming lines", async () => {
  const result = await runRoute([3, 1, 2]);
  assert.equal(result.committed, true);
  assert.deepEqual(result.mutations[2].params, [3, 9]);
});
