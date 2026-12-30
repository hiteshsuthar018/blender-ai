"""Optional headless smoke test; run in Blender with --factory-startup."""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from listener import apply_plan  # noqa: E402

before = {obj.as_pointer() for obj in bpy.context.scene.objects}
actions = [
    {"type": "add_primitive", "primitive": kind, "location": [index * 3, 0, 0], "size": 2}
    for index, kind in enumerate(("cube", "uv_sphere", "torus", "cylinder"))
]
apply_plan(bpy, {"actions": actions})
after = {obj.as_pointer() for obj in bpy.context.scene.objects}
assert before <= after, "Existing scene objects were removed"
new_objs = [obj for obj in bpy.context.scene.objects if obj.as_pointer() not in before]
assert len(new_objs) == 4
assert all(obj.type == "MESH" for obj in new_objs)
assert sorted(tuple(obj.location) for obj in new_objs) == [(0, 0, 0), (3, 0, 0), (6, 0, 0), (9, 0, 0)]
print("Blender smoke test passed: four meshes added, existing scene objects preserved.")
