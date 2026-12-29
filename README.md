# 🧊 Blender AI Assistant

An AI-powered desktop app that lets you control Blender using natural language prompts.
Type "Create a cube and a sphere" → AI generates bpy code → Blender executes it in real time.

**Status: experimental local prototype.** This version executes model-generated Python inside Blender; it does not sandbox or validate that code. Only use it in an isolated, disposable environment with a scratch scene, trusted prompts and no sensitive files or credentials accessible to Blender. Do not expose the server to a network or deploy it publicly. The planned safer design uses validated, allowlisted scene actions, a preview and explicit confirmation before execution.

```
Prompt → Electron App → Express Server → Gemini AI → Socket.io → Blender
```

---

## 📁 Project Structure

```
blender-ai-assistant/
├── electron-app/
│   ├── main.js          ← Electron entry point (window creation)
│   ├── index.html       ← Full UI (prompt input, chat history)
│   └── package.json
├── server/
│   ├── server.js        ← Express + Socket.io + Gemini API
│   └── package.json
├── blender/
│   └── listener.py      ← Run inside Blender (Scripting tab)
├── .env.example         ← Copy to .env and add your API key
└── package.json         ← Root workspace file
```

---

## ⚙️ Prerequisites

| Tool         | Version  | Download |
|--------------|----------|----------|
| Node.js      | 18+      | https://nodejs.org |
| Blender      | 3.x / 4.x | https://blender.org |
| Python       | 3.10+    | (bundled with Blender, or standalone) |
| Gemini API   | —        | https://aistudio.google.com/app/apikey |

---

## 🚀 Setup Instructions

### Step 1 — Clone / Download the project

```bash
cd blender-ai-assistant
```

### Step 2 — Configure environment variables

```bash
cp .env.example server/.env
```

Open `server/.env` and set your Gemini API key:

```env
GEMINI_API_KEY=AIza...your_key_here
PORT=3001
```

### Step 3 — Install Node.js dependencies

**Install server dependencies:**
```bash
cd server
npm install
```

**Install Electron dependencies:**
```bash
cd ../electron-app
npm install
```

---

### Step 4 — Install Python dependencies for Blender

Blender uses its own bundled Python. You need to install `python-socketio` into it.

**Find Blender's Python:**

- **Windows:** `C:\Program Files\Blender Foundation\Blender 4.x\4.x\python\bin\python.exe`
- **macOS:** `/Applications/Blender.app/Contents/Resources/4.x/python/bin/python3.11`
- **Linux:** `/usr/share/blender/4.x/python/bin/python3.11`

**Install the package:**

```bash
# Windows example:
"C:\Program Files\Blender Foundation\Blender 4.x\4.x\python\bin\python.exe" -m pip install python-socketio[client] requests

# macOS example:
/Applications/Blender.app/Contents/Resources/4.x/python/bin/python3.11 -m pip install "python-socketio[client]" requests

# Linux example:
/usr/share/blender/4.x/python/bin/python3.11 -m pip install "python-socketio[client]" requests
```

> ⚠️ Replace `4.x` with your actual Blender version number.

---

## ▶️ Running the App

You need **3 terminals / processes** running simultaneously:

### Terminal 1 — Start the Backend Server

```bash
cd server
node server.js
```

Expected output:
```
🚀 Blender AI Server running on http://localhost:3001
   Waiting for Blender listener & Electron app...
```

---

### Terminal 2 — Start the Electron App

```bash
cd electron-app
npm start
```

The desktop window will open showing the prompt UI.

---

### Terminal 3 — Run the Blender Listener

1. Open **Blender**
2. Switch to the **Scripting** workspace (top menu)
3. Click **"Open"** and load `blender/listener.py`
   — OR — click **"New"** and paste the contents of `listener.py`
4. Click **"Run Script"** (▶ button)

Blender's system console should show:
```
[Blender Listener] 🔌 Connecting to http://localhost:3001 ...
[Blender Listener] ✅ Connected to server!
[Blender Listener] Waiting for code...
```

The status bar in the Electron app will update to show **"Blender connected (1)"**.

---

## 🎯 Example Prompts

| Prompt | What happens in Blender |
|--------|------------------------|
| `Create a cube and a sphere` | Adds a cube + UV sphere to the scene |
| `Add a torus in the center` | Adds a torus at origin |
| `Clear all objects from the scene` | Deletes all mesh objects |
| `Create a cylinder and move it 2 units up` | Adds cylinder, moves it on Z axis |
| `Add 5 random spheres` | Adds 5 spheres at various positions |

---

## 🔧 Troubleshooting

**"Server offline" in Electron app**
→ Make sure `node server.js` is running in the server/ folder.

**"No Blender listener connected"**
→ Run `listener.py` inside Blender's Scripting tab. Check Blender's console for errors.

**`ModuleNotFoundError: No module named 'socketio'`**
→ Install `python-socketio` using Blender's bundled Python (see Step 4 above).
→ Alternatively, add a `sys.path.insert()` at the top of `listener.py` pointing to your Python site-packages.

**Gemini API errors**
→ Double-check your `GEMINI_API_KEY` in `server/.env`.
→ The server auto-falls back from `gemini-2.0-flash-preview` to `gemini-1.5-flash`.

**Blender freezes when running the script**
→ The listener runs in a background thread — Blender should NOT freeze. If it does, check that you're using the `threading` approach in listener.py (it's already set up correctly).

---

## 🏗️ Architecture

```
┌─────────────────┐     POST /generate      ┌──────────────────────┐
│  Electron App   │ ──────────────────────► │   Express Server     │
│  (index.html)   │ ◄────────────────────── │   (server.js)        │
└─────────────────┘     {code, status}       └──────────┬───────────┘
                                                         │
                                              Gemini API │ generateContent()
                                                         │
                                             Socket.io   │ emit("run-code")
                                                         ▼
                                             ┌──────────────────────┐
                                             │   Blender Listener   │
                                             │   (listener.py)      │
                                             │   exec(bpy_code)     │
                                             └──────────────────────┘
```

---

## 🔮 Future Improvements (Not in MVP)

- [ ] Replace raw generated Python execution with validated, allowlisted scene actions and explicit confirmation
- [ ] Restrict server access to loopback and add authenticated client handling
- [ ] Add automated action-validation and integration tests
- [ ] Scene memory (send current scene state with each prompt)
- [ ] Undo/redo support
- [ ] Save/export generated scripts
- [ ] Multi-model support (GPT-4, local LLMs)
- [ ] Blender addon packaging (`.zip` installable)
- [ ] Render preview in Electron sidebar

---

## 📄 License

MIT — use freely, build something cool.
