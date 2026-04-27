/**
 * server.js — Blender AI Assistant Backend
 * Handles: Gemini API calls, Socket.io relay to Blender
 */

require("dotenv").config();
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const { GoogleGenAI } = require("@google/genai");

// ─── App Setup ───────────────────────────────────────────────────────────────
const app = express();
const httpServer = http.createServer(app);

// Socket.io — allow both Electron app and Blender to connect
const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

app.use(cors());
app.use(express.json());

// ─── Gemini Setup ────────────────────────────────────────────────────────────
const genAI = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// ─── Track connected Blender clients ─────────────────────────────────────────
const blenderClients = new Set();

io.on("connection", (socket) => {
  console.log(`[Socket.io] Client connected: ${socket.id}`);

  // Blender registers itself with this event
  socket.on("blender-ready", () => {
    blenderClients.add(socket.id);
    console.log(`[Socket.io] Blender listener registered: ${socket.id}`);
  });

  socket.on("disconnect", () => {
    blenderClients.delete(socket.id);
    console.log(`[Socket.io] Client disconnected: ${socket.id}`);
  });
});

// ─── Helper: Clean AI response ────────────────────────────────────────────────
function cleanCode(raw) {
  // Strip markdown code fences if Gemini wraps in ```python ... ```
  let code = raw
    .replace(/^```(?:python)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  // Safety: always ensure bpy is imported
  if (!code.includes("import bpy")) {
    code = "import bpy\n" + code;
  }

  return code;
}

// ─── POST /generate ───────────────────────────────────────────────────────────
app.post("/generate", async (req, res) => {
  const { prompt } = req.body;

  if (!prompt || prompt.trim() === "") {
    return res.status(400).json({ error: "Prompt is required." });
  }

  console.log(`[Generate] Prompt received: "${prompt}"`);

  // Build the system instruction for Gemini
  const systemInstruction = `You are a Blender Python (bpy) code generator.
Your ONLY job is to write valid Blender Python scripts.

Rules:
- Always start with: import bpy
- Only output raw Python code — NO explanations, NO markdown, NO backticks
- Keep code minimal and working
- For creating objects, always use bpy.ops or bpy.data
- Clear scene before adding objects unless told otherwise
- Use bpy.context.scene.collection.objects.link() when needed`;

  const userPrompt = `Write a Blender Python script to: ${prompt}`;

  try {
    // Try gemini-2.0-flash-preview first, fall back to gemini-1.5-flash
    let modelName = "gemini-3-flash-preview";
    let response;

    try {
      response = await genAI.models.generateContent({
        model: modelName,
        contents: userPrompt,
        config: {
          systemInstruction,
          temperature: 0.2, // Low temp = more deterministic code
        },
      });
    } catch (modelErr) {
      console.warn(
        `[Generate] ${modelName} failed, falling back to gemini-1.5-flash`
      );
      modelName = "gemini-1.5-flash";
      response = await genAI.models.generateContent({
        model: modelName,
        contents: userPrompt,
        config: {
          systemInstruction,
          temperature: 0.2,
        },
      });
    }

    const rawCode = response.text;
    const cleanedCode = cleanCode(rawCode);

    console.log(`[Generate] Code generated (${modelName}):\n${cleanedCode}\n`);

    // ── Emit to all connected Blender clients ──
    if (blenderClients.size === 0) {
      console.warn("[Generate] No Blender clients connected — code not sent.");
    } else {
      blenderClients.forEach((clientId) => {
        io.to(clientId).emit("run-code", cleanedCode);
      });
      console.log(
        `[Generate] Code emitted to ${blenderClients.size} Blender client(s).`
      );
    }

    return res.json({
      success: true,
      code: cleanedCode,
      blenderConnected: blenderClients.size > 0,
      model: modelName,
    });
  } catch (err) {
    console.error("[Generate] Error:", err.message);
    return res.status(500).json({ error: err.message });
  }
});

// ─── GET /status ─────────────────────────────────────────────────────────────
app.get("/status", (req, res) => {
  res.json({
    server: "running",
    blenderClients: blenderClients.size,
  });
});

// ─── Start ───────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;
httpServer.listen(PORT, () => {
  console.log(`\n🚀 Blender AI Server running on http://localhost:${PORT}`);
  console.log(`   Waiting for Blender listener & Electron app...\n`);
});
