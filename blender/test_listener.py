import unittest
from types import SimpleNamespace
from listener import validate_plan, apply_plan


def primitive(kind="cube", **overrides):
    return {"type": "add_primitive", "primitive": kind,
            "location": [0, 0, 0], "size": 1, **overrides}


def plan(*actions):
    return {"actions": list(actions)}


class ListenerTests(unittest.TestCase):
    def test_allowed_primitives(self):
        value = plan(*(primitive(k) for k in ("cube", "uv_sphere", "torus", "cylinder")))
        self.assertEqual(validate_plan(value), value)

    def test_invalid_actions(self):
        invalid = [
            plan(), plan(primitive("unknown")), plan("import bpy"),
            plan(primitive(type="delete_all")), plan(primitive(code="script text")),
            plan(primitive(size=True)), plan(primitive(size=0)),
            plan(primitive(size=float("inf"))), plan(primitive(location=[1, 2])),
            plan(primitive(location=[101, 0, 0])), plan(primitive(location=[False, 0, 0])),
            plan(*([primitive()] * 21)),
        ]
        for value in invalid:
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_plan(value)

    def make_fake_bpy(self, mode="OBJECT"):
        calls = []
        mesh = SimpleNamespace(
            primitive_cube_add=lambda **kwargs: calls.append(("cube", kwargs)),
            primitive_uv_sphere_add=lambda **kwargs: calls.append(("uv_sphere", kwargs)),
            primitive_torus_add=lambda **kwargs: calls.append(("torus", kwargs)),
            primitive_cylinder_add=lambda **kwargs: calls.append(("cylinder", kwargs)),
        )
        return SimpleNamespace(context=SimpleNamespace(mode=mode),
                               ops=SimpleNamespace(mesh=mesh)), calls

    def test_valid_fixed_calls(self):
        fake, calls = self.make_fake_bpy()
        apply_plan(fake, plan(*(primitive(k, size=2) for k in ("cube", "uv_sphere", "torus", "cylinder"))))
        self.assertEqual([name for name, _ in calls], ["cube", "uv_sphere", "torus", "cylinder"])
        self.assertEqual(calls[0][1], {"size": 2, "location": (0, 0, 0)})
        self.assertEqual(calls[1][1], {"radius": 1, "location": (0, 0, 0)})

    def test_invalid_last_action_prevents_any_mutation(self):
        fake, calls = self.make_fake_bpy()
        with self.assertRaises(ValueError):
            apply_plan(fake, plan(primitive(), primitive("not_allowed")))
        self.assertEqual(calls, [])

    def test_edit_mode_prevents_any_mutation(self):
        fake, calls = self.make_fake_bpy("EDIT_MESH")
        with self.assertRaises(RuntimeError):
            apply_plan(fake, plan(primitive()))
        self.assertEqual(calls, [])


if __name__ == "__main__":
    unittest.main()
