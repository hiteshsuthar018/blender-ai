"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { validatePlan, parsePlan, validToken, matchesToken, PreviewStore } = require("./scene-actions");

const primitive = (kind = "cube", overrides = {}) => ({
  type: "add_primitive", primitive: kind, location: [0, 0, 0], size: 1, ...overrides,
});
const plan = (...actions) => ({ actions });

test("all four primitives accepted and cloned", () => {
  const original = plan(...["cube", "uv_sphere", "torus", "cylinder"].map((k) => primitive(k)));
  const validated = parsePlan(JSON.stringify(original));
  assert.deepEqual(validated, original);
  const copied = validatePlan(original);
  copied.actions[0].location[0] = 50;
  assert.equal(original.actions[0].location[0], 0);
});
test("reject unknown operations, executable text and unknown keys", () => {
  for (const value of [
    plan(primitive("cube", { type: "delete_all" })),
    plan(primitive("cube", { data: "script text" })),
    plan(primitive("os.system")),
    { actions: [primitive()], script: "not an action" },
    { actions: ["import bpy"] },
    {},
  ]) assert.throws(() => validatePlan(value));
  assert.throws(() => parsePlan("import bpy"));
  assert.throws(() => parsePlan("x".repeat(20 * 1024)));
});
test("reject non-numeric coordinates, size and excessive action counts", () => {
  for (const value of [
    plan(primitive("cube", { location: [0, 1] })),
    plan(primitive("cube", { location: [0, "1", 0] })),
    plan(primitive("cube", { location: [0, 101, 0] })),
    plan(primitive("cube", { size: Infinity })),
    plan(primitive("cube", { size: 0 })),
    plan(primitive("cube", { size: true })),
    plan(...Array(21).fill(primitive())),
    plan(),
  ]) assert.throws(() => validatePlan(value));
});
test("authentication rejects missing, invalid or mismatched token", () => {
  assert.equal(validToken("a".repeat(64)), true);
  assert.equal(matchesToken("a".repeat(64), "a".repeat(64)), true);
  assert.equal(matchesToken("f".repeat(64), "a".repeat(64)), false);
  assert.equal(matchesToken(undefined, "a".repeat(64)), false);
  assert.equal(validToken("token"), false);
});
test("confirmation accepts stored plan only, once and for original listener", () => {
  const previews = new PreviewStore();
  const input = plan(primitive());
  const p = previews.create(input, "listener1");
  input.actions[0].size = 9;
  p.plan.actions[0].size = 8;
  assert.throws(() => previews.consume(p.id, "other"));
  assert.deepEqual(previews.consume(p.id, "listener1"), plan(primitive()));
  assert.throws(() => previews.consume(p.id, "listener1"));
});
test("preview expiry, discard and memory bound", () => {
  let time = 1;
  const previews = new PreviewStore({ now: () => time, ttlMs: 10, capacity: 1 });
  assert.throws(() => previews.create(plan(primitive()), null));
  const p = previews.create(plan(primitive()), "listener1");
  assert.throws(() => previews.create(plan(primitive()), "listener1"));
  time += 10;
  assert.throws(() => previews.consume(p.id, "listener1"));
  const second = previews.create(plan(primitive()), "listener1");
  previews.discard(second.id);
  assert.throws(() => previews.consume(second.id, "listener1"));
});
