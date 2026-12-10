import test from "node:test";
import assert from "node:assert/strict";
import { createRequireRoles, verifyToken } from "../middleWare/auth.middleware.js";

const responseRecorder = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("production-order manager policy rejects an operator", async () => {
  const authorize = createRequireRoles(async () => ({ role: "OPERATOR", is_active: 1 }));
  const req = { user: { id: 4, role: "OPERATOR" } };
  const res = responseRecorder();
  let continued = false;

  await authorize("SYSTEM_ADMIN", "ADMIN")(req, res, () => { continued = true; });

  assert.equal(res.statusCode, 403);
  assert.equal(continued, false);
});

test("authorization uses the current database role instead of a stale JWT role", async () => {
  const authorize = createRequireRoles(async () => ({ role: "ADMIN", is_active: 1 }));
  const req = { user: { id: 5, role: "SYSTEM_ADMIN" } };
  const res = responseRecorder();
  let continued = false;

  await authorize("SYSTEM_ADMIN", "ADMIN")(req, res, () => { continued = true; });

  assert.equal(req.user.role, "ADMIN");
  assert.equal(continued, true);
});

test("inactive accounts cannot pass role authorization", async () => {
  const authorize = createRequireRoles(async () => ({ role: "SYSTEM_ADMIN", is_active: 0 }));
  const res = responseRecorder();

  await authorize("SYSTEM_ADMIN")({ user: { id: 6 } }, res, () => assert.fail("must not continue"));

  assert.equal(res.statusCode, 401);
});

test("role authorization rejects requests without a verified identity", async () => {
  const authorize = createRequireRoles(async () => assert.fail("database must not be queried"));
  const res = responseRecorder();

  await authorize("SYSTEM_ADMIN")({}, res, () => assert.fail("must not continue"));

  assert.equal(res.statusCode, 401);
});

test("JWT middleware rejects a request without a bearer token", () => {
  const res = responseRecorder();

  verifyToken({ headers: {} }, res, () => assert.fail("must not continue"));

  assert.equal(res.statusCode, 401);
});
