"use strict";

// Offline route-contract tests. Substitute external model and transports while
// executing the real server entrypoint. This is not a network integration test.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const sceneActions = require("./scene-actions");

function harness() {
  const routes = new Map();
  const middleware = [];
  const emissions = [];
  let connectionHandler;
  let socketAuth;
  let listenArgs;
  let modelResponse = JSON.stringify({ actions: [
    { type: "add_primitive", primitive: "cube", location: [0, 0, 0], size: 1 },
  ] });
  const app = {
    use: (handler) => middleware.push(handler),
    post: (path, handler) => routes.set(path, handler),
    get: (path, handler) => routes.set(path, handler),
  };
  const express = () => app;
  express.json = () => (_req, _res, next) => next();
  class SocketServer {
    use(handler) { socketAuth = handler; }
    on(_event, handler) { connectionHandler = handler; }
    to(listenerId) {
      return { emit: (name, payload) => emissions.push({ listenerId, name, payload }) };
    }
  }
  class Model {
    models = { generateContent: async () => ({ text: modelResponse }) };
  }
  const token = "c".repeat(64);
  const mocks = {
    "dotenv": { config() {} },
    "express": express,
    "http": { createServer: () => ({ listen: (...args) => { listenArgs = args; } }) },
    "socket.io": { Server: SocketServer },
    "@google/genai": { GoogleGenAI: Model },
    "./scene-actions": sceneActions,
    "node:path": require("node:path"),
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("./server.js"), "utf8"), {
    require: (module) => mocks[module],
    __dirname: __dirname,
    process: { env: { GEMINI_API_KEY: "test-fixture", BLENDER_AI_TOKEN: token } },
    console: { log() {} },
  });

  const response = () => ({
    statusCode: 200, data: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.data = value; return this; },
  });

  return {
    emissions, listenArgs, token,
    modelText(value) { modelResponse = value; },
    connect(id, suppliedToken = token) {
      const handlers = new Map();
      const socket = { id, handshake: { auth: { token: suppliedToken } },
        on(name, handler) { handlers.set(name, handler); } };
      let error;
      socketAuth(socket, (err) => { error = err; });
      if (error) return null;
      connectionHandler(socket);
      handlers.get("blender-ready")();
      return () => handlers.get("disconnect")();
    },
    async request(route, body, suppliedToken = token) {
      const req = { body, get: () => "Bearer " + suppliedToken };
      const res = response();
      let accepted = false;
      middleware[0](req, res, () => { accepted = true; });
      if (accepted) await routes.get(route)(req, res);
      return res;
    },
  };
}

test("server binds to loopback and rejects unauthorized API/socket clients", async () => {
  const app = harness();
  assert.equal(app.listenArgs[0], 3001);
  assert.equal(app.listenArgs[1], "127.0.0.1");
  assert.equal((await app.request("/status", {}, "bad-token")).statusCode, 401);
  assert.equal(app.connect("attacker", "bad-token"), null);
  assert.equal((await app.request("/status", {})).data.blenderClients, 0);
});
test("generation previews only; strict single use confirm dispatches fixed plan", async () => {
  const app = harness();
  app.connect("first");
  const preview = await app.request("/generate", { prompt: "Add a cube" });
  assert.equal(preview.statusCode, 200);
  assert.equal(app.emissions.length, 0);
  const rejected = await app.request("/confirm", { id: preview.data.id, plan: preview.data.plan });
  assert.equal(rejected.statusCode, 400);
  assert.equal(app.emissions.length, 0);
  assert.equal((await app.request("/confirm", { id: preview.data.id })).statusCode, 200);
  assert.equal(app.emissions[0].name, "apply-actions");
  assert.equal(app.emissions[0].listenerId, "first");
  assert.equal((await app.request("/confirm", { id: preview.data.id })).statusCode, 409);
  assert.equal(app.emissions.length, 1);
});
test("discard, invalid model response, and listener changes are fail-closed", async () => {
  const app = harness();
  const disconnect = app.connect("first");
  let preview = await app.request("/generate", { prompt: "Add a cube" });
  await app.request("/discard", { id: preview.data.id });
  assert.equal((await app.request("/confirm", { id: preview.data.id })).statusCode, 409);
  preview = await app.request("/generate", { prompt: "Add a cube" });
  app.connect("second");
  assert.equal((await app.request("/confirm", { id: preview.data.id })).statusCode, 409);
  disconnect();
  assert.equal((await app.request("/confirm", { id: preview.data.id })).statusCode, 409);
  app.modelText('{"actions":[{"type":"delete_all"}]}');
  assert.equal((await app.request("/generate", { prompt: "Delete everything" })).statusCode, 422);
  assert.equal(app.emissions.length, 0);
});
