"""Receive validated scene plans. Run from Blender's Scripting workspace.

The socket callback queues data only; bpy operations run on the main thread
via Blender's timer. No model-provided text is interpreted as Python.
"""

import math
import os
import queue
import re
import threading

PRIMITIVES = {"cube", "uv_sphere", "torus", "cylinder"}


def in_range(value, low, high):
    return type(value) in (int, float) and low <= value <= high and math.isfinite(value)


def validate_plan(value):
    if (not isinstance(value, dict) or set(value) != {"actions"}
            or not isinstance(value["actions"], list)
            or not 1 <= len(value["actions"]) <= 20):
        raise ValueError("Invalid scene plan")

    actions = []
    for action in value["actions"]:
        if not isinstance(action, dict) or set(action) != {"type", "primitive", "location", "size"}:
            raise ValueError("Invalid action")
        location = action["location"]
        if (action["type"] != "add_primitive"
                or not isinstance(action["primitive"], str)
                or action["primitive"] not in PRIMITIVES
                or not isinstance(location, list) or len(location) != 3
                or not all(in_range(x, -100, 100) for x in location)
                or not in_range(action["size"], 0.05, 10)):
            raise ValueError("Unsupported or invalid action")
        actions.append({"type": "add_primitive", "primitive": action["primitive"],
                        "location": list(location), "size": action["size"]})
    return {"actions": actions}


def apply_plan(bpy, plan):
    """Validate the entire plan before changing the scene."""
    plan = validate_plan(plan)
    if bpy.context.mode != "OBJECT":
        raise RuntimeError("Switch Blender to Object Mode first.")
    for action in plan["actions"]:
        kind, size = action["primitive"], action["size"]
        location = tuple(action["location"])
        # Fixed trusted operations only, never getattr, eval or exec.
        if kind == "cube":
            bpy.ops.mesh.primitive_cube_add(size=size, location=location)
        elif kind == "uv_sphere":
            bpy.ops.mesh.primitive_uv_sphere_add(radius=size / 2, location=location)
        elif kind == "torus":
            bpy.ops.mesh.primitive_torus_add(major_radius=size / 2,
                                           minor_radius=size / 6, location=location)
        elif kind == "cylinder":
            bpy.ops.mesh.primitive_cylinder_add(radius=size / 2, depth=size, location=location)


def start_listener():
    import builtins
    import bpy
    import socketio

    token = os.environ.get("BLENDER_AI_TOKEN", "")
    port = os.environ.get("PORT", "3001")
    if not re.fullmatch(r"[0-9a-fA-F]{64}", token):
        raise RuntimeError("Set BLENDER_AI_TOKEN before starting Blender.")
    if not port.isdigit() or not 1024 <= int(port) <= 65535:
        raise RuntimeError("Invalid local server port.")
    if getattr(builtins, "_blender_ai_listener_running", False):
        print("[Blender AI] Listener already running. Restart Blender to reload it.")
        return

    sio = socketio.Client(reconnection=True, reconnection_attempts=10)
    actions = queue.Queue(maxsize=8)

    @sio.event
    def connect():
        sio.emit("blender-ready")
        print("[Blender AI] Connected")

    @sio.event
    def disconnect():
        # Do not apply queued actions after losing the authenticated connection.
        while True:
            try:
                actions.get_nowait()
            except queue.Empty:
                break
        print("[Blender AI] Disconnected")

    @sio.on("apply-actions")
    def receive_plan(payload):
        try:
            if not isinstance(payload, dict) or set(payload) != {"id", "plan"}:
                raise ValueError("Invalid envelope")
            if not isinstance(payload["id"], str) or not re.fullmatch(r"[0-9a-fA-F-]{36}", payload["id"]):
                raise ValueError("Invalid preview ID")
            actions.put_nowait(validate_plan(payload["plan"]))
        except (ValueError, queue.Full):
            print("[Blender AI] Invalid or busy. Plan not queued.")

    def tick():
        if sio.connected:
            try:
                plan = actions.get_nowait()
            except queue.Empty:
                return 0.2
            try:
                apply_plan(bpy, plan)
                print("[Blender AI] Scene plan applied")
            except Exception:
                # Individual operations may have succeeded before an error.
                print("[Blender AI] Plan failed or partially applied; inspect the scene.")
        return 0.2

    def connect_server():
        try:
            sio.connect(f"http://127.0.0.1:{port}", auth={"token": token})
            sio.wait()
        except Exception:
            print("[Blender AI] Connection failed. Check local server and token.")

    # Blender API access belongs to the thread that starts the script.
    bpy.app.timers.register(tick, persistent=True)
    builtins._blender_ai_listener_running = True
    threading.Thread(target=connect_server, daemon=True).start()


if __name__ == "__main__":
    start_listener()
