"use strict";

const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { GoogleGenAI } = require("@google/genai");
const { parsePlan, validToken, matchesToken, PreviewStore } = require("./scene-actions");

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || 3001);
const token = process.env.BLENDER_AI_TOKEN;
if (!validToken(token)) {
  throw new Error("Set BLENDER_AI_TOKEN to a randomly generated 64-character hex value.");
}
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) {
  throw new Error("PORT must be an integer between 1024 and 65535.");
}
if (!process.env.GEMINI_API_KEY) throw new Error("Set GEMINI_API_KEY.");

const app = express();
const httpServer = http.createServer(app);
// No wildcard CORS; the Electron main process and native Blender client do
// not need cross-origin access. Authentication is required for both transports.
const io = new Server(httpServer, { maxHttpBufferSize: 16 * 1024 });
const genAI = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const previews = new PreviewStore();
const blenderClients = new Set();

app.use((req, res, next) => {
  const supplied = req.get("authorization") || "";
  if (!supplied.startsWith("Bearer ") || !matchesToken(supplied.slice(7), token)) {
    return res.status(401).json({ error: "Unauthorized local client." });
  }
  next();
});
app.use(express.json({ limit: "8kb" }));

io.use((socket, next) => {
  if (!matchesToken(socket.handshake.auth?.token, token)) {
    return next(new Error("Unauthorized local client."));
  }
  next();
});
io.on("connection", (socket) => {
  socket.on("blender-ready", () => blenderClients.add(socket.id));
  socket.on("disconnect", () => blenderClients.delete(socket.id));
});

const MODEL = process.env.GEMINI_MODEL || "gemini-3-flash-preview";
const systemInstruction = `Translate a modelling prompt into a JSON object with this exact shape:
{"actions":[{"type":"add_primitive","primitive":"cube","location":[0,0,0],"size":1}]}
Allowed primitives: cube, uv_sphere, torus, cylinder.
Only add primitives, at most 20. Location has exactly 3 numbers between -100 and 100;
size is a number between 0.05 and 10. All fields are required. No other fields.
Do not clear, delete, modify existing objects, access files, write Python or attempt
unsupported actions. If the prompt cannot be represented exactly, return {"actions":[]}.
Return JSON only. The user will preview and confirm before any scene changes.`;

function singleListener() {
  return blenderClients.size === 1 ? [...blenderClients][0] : null;
}

app.post("/generate", async (req, res) => {
  const prompt = req.body?.prompt;
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 1000) {
    return res.status(400).json({ error: "Prompt must contain 1 to 1000 characters." });
  }
  const listenerId = singleListener();
  if (!listenerId) return res.status(409).json({ error: "Connect exactly one Blender listener." });
  let response;
  try {
    response = await genAI.models.generateContent({
      model: MODEL, contents: prompt,
      config: { systemInstruction, temperature: 0.2, responseMimeType: "application/json" },
    });
  } catch {
    // Avoid reflecting upstream errors, credentials or model text to clients.
    return res.status(502).json({ error: "Model request failed." });
  }
  try {
    if (singleListener() !== listenerId) {
      return res.status(409).json({ error: "Blender listener changed; generate another preview." });
    }
    return res.json({ ...previews.create(parsePlan(response.text), listenerId), model: MODEL });
  } catch {
    return res.status(422).json({ error: "No valid supported scene actions. Try adding a few simple primitives." });
  }
});

app.post("/confirm", (req, res) => {
  const id = req.body?.id;
  if (typeof id !== "string" || !/^[\da-f-]{36}$/i.test(id) ||
      Object.keys(req.body).length !== 1) {
    return res.status(400).json({ error: "Confirmation requires only the preview ID." });
  }
  const listenerId = singleListener();
  if (!listenerId) return res.status(409).json({ error: "Connect exactly one Blender listener." });
  try {
    const plan = previews.consume(id, listenerId);
    io.to(listenerId).emit("apply-actions", { id, plan });
    // This means the plan was dispatched, not that Blender has executed it.
    return res.json({ dispatched: true });
  } catch {
    return res.status(409).json({ error: "Preview expired, already used, or Blender listener changed." });
  }
});

app.post("/discard", (req, res) => {
  if (typeof req.body?.id === "string") previews.discard(req.body.id);
  res.json({ discarded: true });
});
app.get("/status", (_req, res) => {
  res.json({ server: "running", blenderClients: blenderClients.size });
});
app.use((err, _req, res, _next) => {
  res.status(err.status === 413 ? 413 : 400).json({ error: "Invalid request." });
});

httpServer.listen(PORT, HOST, () => {
  console.log(`Blender AI Server listening locally at http://${HOST}:${PORT}`);
});
