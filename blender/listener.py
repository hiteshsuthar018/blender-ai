"""
listener.py — Blender AI Assistant Listener
============================================
Run this script inside Blender (Scripting tab → Run Script).
It connects to the backend via Socket.io and listens for "run-code" events.
When code arrives, it executes it inside Blender using exec().

Requirements:
  pip install python-socketio[client] requests

Then copy the full path to your Python's site-packages and add it to
Blender's sys.path (see the sys.path.insert line below).
"""

import sys
import threading
import traceback

sys.path.insert(0, "/Users/hiteshsuthar/.local/lib/python3.13/site-packages")

import socketio
import bpy

# ─── Configuration ────────────────────────────────────────────────────────────
SERVER_URL = "http://localhost:3001"  # Must match your backend PORT

# ─── Socket.io Client ────────────────────────────────────────────────────────
sio = socketio.Client(reconnection=True, reconnection_attempts=10)


@sio.event
def connect():
    print("[Blender Listener] ✅ Connected to server!")
    # Register this client as a Blender listener
    sio.emit("blender-ready")


@sio.event
def disconnect():
    print("[Blender Listener] ⚠️  Disconnected from server.")


@sio.event
def connect_error(data):
    print(f"[Blender Listener] ❌ Connection error: {data}")


# ─── Handle incoming bpy code ────────────────────────────────────────────────
@sio.on("run-code")
def on_run_code(code):
    """
    Receives Python (bpy) code from the backend and executes it in Blender.
    Wrapped in try/except so errors are logged, not crashing Blender.
    """
    print("\n[Blender Listener] 📥 Received code:\n")
    print("─" * 50)
    print(code)
    print("─" * 50)

    # Safety check: ensure bpy is imported in the code
    if "import bpy" not in code:
        code = "import bpy\n" + code

    try:
        # Execute the generated bpy code
        exec(code, {"bpy": bpy})
        print("[Blender Listener] ✅ Code executed successfully.\n")
    except Exception as e:
        print(f"[Blender Listener] ❌ Execution error:\n{traceback.format_exc()}")


# ─── Connect in a background thread ──────────────────────────────────────────
def connect_to_server():
    """Run socket connection in a background thread so Blender doesn't freeze."""
    try:
        print(f"[Blender Listener] 🔌 Connecting to {SERVER_URL} ...")
        sio.connect(SERVER_URL, transports=["websocket", "polling"])
        sio.wait()  # Keep connection alive
    except Exception as e:
        print(f"[Blender Listener] ❌ Failed to connect: {e}")
        print("Make sure the backend server is running: `node server.js`")


# ─── Entry Point ──────────────────────────────────────────────────────────────
# Check if already running to avoid duplicate threads on script re-run
import builtins
if not getattr(builtins, "_blender_ai_listener_running", False):
    builtins._blender_ai_listener_running = True
    thread = threading.Thread(target=connect_to_server, daemon=True)
    thread.start()
    print("[Blender Listener] 🚀 Listener started in background thread.")
    print(f"[Blender Listener] Waiting for code from {SERVER_URL}...")
else:
    print("[Blender Listener] ℹ️  Listener already running.")