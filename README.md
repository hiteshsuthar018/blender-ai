# Blender AI Assistant

A local desktop prototype that translates natural-language modelling requests into **reviewable primitive-addition plans** for Blender, using Electron, Express, Gemini and Socket.IO.

> **Experimental, local-only project.** Never deploy this server publicly. The first release executed raw model-generated Python. This security revision removes that execution route, adds strict allowlists and separate confirmation, binds the server to loopback, and requires a shared token. This is not a sandbox or a defense against hostile local software with access to your token. Use a disposable scene and inspect it before saving.

## What is supported?

| Prompt | Expected preview |
| --- | --- |
| Create a cube and sphere | Add two new primitives |
| Add a torus at the origin | Add a torus |
| Add a cylinder two units above the origin | Add a cylinder at `[0,0,2]` |
| Add five spheres at different positions | Add five spheres |

Only **cube, UV sphere, torus and cylinder** creation is supported. No deletion, scene-clearing, arbitrary property modification, scripting, file access, or arbitrary Blender operation names. Locations must be within ±100 units, and size must be between 0.05 and 10. Each plan permits at most 20 actions. Unsupported requests produce an error rather than falling back to generated code.

```mermaid
flowchart LR
  UI[Electron renderer] -->|Narrow IPC| Main[Electron main]
  Main -->|Local authenticated POST| API[Express: preview]
  API --> Model[Gemini JSON]
  Model --> Validator[Strict action validation]
  Validator --> Preview[Expiring server preview]
  Preview --> UI
  UI -->|Explicit confirm: preview ID only| Main
  Main --> Confirm[Express: confirm once]
  Confirm -->|Authenticated Socket.IO, one listener| Listener[Blender: validate and queue]
  Listener -->|Main-thread timer| Scene[Fixed bpy primitive operations]
```

The model's response is treated as untrusted data. The server owns the validated preview and will dispatch it only once, within five minutes, to the same single listener. The Blender listener validates independently before invoking a fixed set of `bpy.ops.mesh` operations on the main thread. A dispatched plan is not an execution receipt; inspect Blender's console and scene. Blender runtime errors can cause partial application, so undo or restore your scratch scene if needed.

## Setup

### Prerequisites

- Node.js 20+ and npm
- Blender 3.x or 4.x
- A Gemini API key from your own account (usage may be billed by your provider)
- `python-socketio[client]` and `requests`, installed into Blender's bundled Python

Clone the repository and install the existing dependencies:

```bash
git clone https://github.com/hiteshsuthar018/blender-ai.git
cd blender-ai
npm install
cp .env.example server/.env
```

Generate a local authentication token:

```bash
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

Fill in `server/.env` with your own Gemini API key and the generated 64-character hex token. The default model is the existing prototype's Gemini Flash preview model; set `GEMINI_MODEL` to a currently available compatible model in your account if needed. Do not commit your key or token.

The server, Electron and Blender must use the **same token and port**. Electron and Blender read `BLENDER_AI_TOKEN` (and optional `PORT`) from their process environments. Start these from a terminal with the environment set. For example, on Linux or macOS, in each relevant terminal:

```bash
read -rsp 'Local token: ' BLENDER_AI_TOKEN; echo
export BLENDER_AI_TOKEN
export PORT=3001
```

Use the token already placed in `server/.env`. On Windows PowerShell, set `$env:BLENDER_AI_TOKEN` and `$env:PORT` in the shell that starts the process, using the same local value. Do not paste tokens into source files.

Install Python dependencies using the Python interpreter bundled with Blender:

```bash
/path/to/blender-python -m pip install "python-socketio[client]" requests
```

Replace that path with your actual Blender Python executable. If Blender's bundled Python does not have pip, consult Blender's documentation for its Python environment. No machine-specific site-packages path is embedded in the listener anymore.

### Run the local app

1. From the repository root, `npm run start:server`. It must print the loopback address `http://127.0.0.1:3001`.
2. Start Blender from a token-configured terminal (for example `blender` on Linux or the Blender application executable on Windows/macOS). Open `blender/listener.py` in the Scripting workspace and choose **Run Script**. Use Object Mode. Restart Blender if updating from the older raw-code listener; don't run both versions together.
3. From another token-configured terminal at the repository root, `npm run start:electron`.
4. Wait for the status bar to show exactly one listener, enter a supported prompt and select **Preview**. Review the JSON plan, then select **Confirm & send to Blender**, or discard the preview. No generation request alone modifies the scene.

The desktop renderer uses restricted IPC, context isolation and sandboxing; the token remains in Electron's main process. The backend does not allow wildcard CORS and rejects unauthenticated API and Socket.IO clients.

## Tests

No API key or model call is needed for validation tests:

```bash
npm --workspace server test
python3 -m unittest discover -s blender -p 'test_*.py'
```

Optional actual Blender smoke test; it creates four primitive meshes in a fresh factory scene and verifies that all original objects remain:

```bash
blender --background --factory-startup --python-exit-code 1 --python blender/smoke_test.py
```

The tests cover allowlist acceptance, invalid/extra keys, unsafe action types, numeric bounds, count limits, token matching, immutable one-time previews, expiry, discard, listener changes, and validation before scene mutation. Offline route-contract tests execute the server entry point with substituted model and transport dependencies. They do not exercise Gemini's live API or establish that every Blender version and operating system has been tested.

## Remaining work

- Confirmed execution acknowledgements and per-action results
- Explicit scene-target identity and controlled undo/rollback
- End-to-end live Gemini, Electron and Socket.IO tests across operating systems
- Additional safe modelling operations with validation and appropriate previews
- Blender addon packaging

This revision includes AI-assisted maintenance and is offered for review; it is not a claim of production readiness.

## License

MIT (as documented in the original project).
