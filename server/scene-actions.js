"use strict";

const { randomUUID, timingSafeEqual } = require("node:crypto");

const PRIMITIVES = new Set(["cube", "uv_sphere", "torus", "cylinder"]);
const MAX_ACTIONS = 20;
const MAX_TEXT_BYTES = 16 * 1024;

function hasKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key));
}

function inRange(value, min, max) {
  return typeof value === "number" && Number.isFinite(value) &&
    value >= min && value <= max;
}

// Only additive actions on new primitives are supported. No script strings,
// arbitrary Blender operation names, file paths, attributes or scene deletion.
function validatePlan(value) {
  if (!hasKeys(value, ["actions"]) || !Array.isArray(value.actions) ||
      value.actions.length < 1 || value.actions.length > MAX_ACTIONS) {
    throw new Error("Plan must contain between 1 and 20 actions.");
  }
  return {
    actions: value.actions.map((action) => {
      if (!hasKeys(action, ["type", "primitive", "location", "size"]) ||
          action.type !== "add_primitive" || !PRIMITIVES.has(action.primitive) ||
          !Array.isArray(action.location) || action.location.length !== 3 ||
          !action.location.every((coordinate) => inRange(coordinate, -100, 100)) ||
          !inRange(action.size, 0.05, 10)) {
        throw new Error("Unsupported or invalid scene action.");
      }
      return { type: "add_primitive", primitive: action.primitive,
        location: [...action.location], size: action.size };
    }),
  };
}

function parsePlan(raw) {
  if (typeof raw !== "string" || Buffer.byteLength(raw, "utf8") > MAX_TEXT_BYTES) {
    throw new Error("Invalid plan response.");
  }
  return validatePlan(JSON.parse(raw));
}

function validToken(token) {
  return typeof token === "string" && /^[0-9a-f]{64}$/i.test(token);
}

function matchesToken(candidate, expected) {
  if (!validToken(candidate) || !validToken(expected)) return false;
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(expected));
}

// Server-owned, expiring, single-use previews. Confirmation accepts only an ID,
// never an edited plan. Bind a preview to the listener present when it was made.
class PreviewStore {
  constructor({ now = Date.now, ttlMs = 5 * 60 * 1000, capacity = 32 } = {}) {
    this.now = now;
    this.ttlMs = ttlMs;
    this.capacity = capacity;
    this.pending = new Map();
  }
  prune() {
    for (const [id, item] of this.pending) {
      if (this.now() >= item.expiresAt) this.pending.delete(id);
    }
  }
  create(plan, listenerId) {
    this.prune();
    if (!listenerId) throw new Error("Connect exactly one Blender listener first.");
    if (this.pending.size >= this.capacity) throw new Error("Too many previews. Try again later.");
    const id = randomUUID();
    const item = { plan: validatePlan(plan), listenerId, expiresAt: this.now() + this.ttlMs };
    this.pending.set(id, item);
    return { id, plan: validatePlan(item.plan), expiresAt: item.expiresAt };
  }
  consume(id, listenerId) {
    this.prune();
    const item = this.pending.get(id);
    if (!item || !listenerId || item.listenerId !== listenerId) {
      throw new Error("Preview expired, already used, or Blender listener changed.");
    }
    this.pending.delete(id);
    return validatePlan(item.plan);
  }
  discard(id) {
    this.pending.delete(id);
  }
}

module.exports = { validatePlan, parsePlan, validToken, matchesToken, PreviewStore };
