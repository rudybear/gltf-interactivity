# Extension Object Model templates (draft / vendor extensions) for the Python
# runtime: Engine(..., object_model_extensions=rows). Run:
#   PYTHONPATH=../src/py python3 -m unittest test_object_model_extensions
# (object-model-extensions.test.ts runs it under vitest).
import unittest

from gltfi_runtime.engine import Engine
from gltfi_runtime import pointer as ptr

ROWS = [
    {"template": "/extensions/KHR_audio_emitter/sources/{}/playing", "type": "bool", "access": "rw", "extension": "KHR_audio_emitter"},
    {"template": "/extensions/KHR_audio_emitter/emitters/{}/gain", "type": "float", "access": "rw", "extension": "KHR_audio_emitter"},
    {"template": "/extensions/KHR_audio_emitter/emitters.length", "type": "int", "access": "ro", "extension": "KHR_audio_emitter"},
]


def doc():
    return {"extensions": {"KHR_audio_emitter": {"emitters": [{"gain": 1}], "sources": [{}]}}}


def probe(rows=None):
    out = {}
    writes = []

    def setup(rt):
        def start():
            out["playing"] = rt.ptr_set("/extensions/KHR_audio_emitter/sources/0/playing", "bool", True)
            out["gain"] = rt.ptr_set("/extensions/KHR_audio_emitter/emitters/0/gain", "float", 0.25)
            out["gain_wrong_type"] = rt.ptr_set("/extensions/KHR_audio_emitter/emitters/0/gain", "float3", [0, 0, 0])
            out["length_set"] = rt.ptr_set("/extensions/KHR_audio_emitter/emitters.length", "int", 4)
            out["unknown"] = rt.ptr_set("/extensions/KHR_audio_emitter/sources/0/unknown", "bool", True)
            out["gain_read"] = rt.ptr_get("/extensions/KHR_audio_emitter/emitters/0/gain", "float")
            out["length_read"] = rt.ptr_get("/extensions/KHR_audio_emitter/emitters.length", "int")

        rt.on_start(start)

    eng = Engine(setup, gltf=doc(), on_pointer_set=lambda p, v: writes.append(p), object_model_extensions=rows)
    eng.start()
    return out, writes


class ObjectModelExtensions(unittest.TestCase):
    def test_registered_pointers(self):
        out, writes = probe(ROWS)
        self.assertEqual((out["playing"], out["gain"], out["gain_wrong_type"], out["length_set"], out["unknown"]),
                         (True, True, False, False, False))
        self.assertEqual(out["gain_read"], {"value": 0.25, "isValid": True})
        self.assertEqual(out["length_read"], {"value": 1, "isValid": True})
        self.assertEqual(writes, ["/extensions/KHR_audio_emitter/sources/0/playing", "/extensions/KHR_audio_emitter/emitters/0/gain"])

    def test_unregistered_stays_invalid_and_no_leak(self):
        probe(ROWS)
        out, writes = probe()
        self.assertEqual(writes, [])
        self.assertFalse(out["playing"])
        self.assertFalse(out["gain_read"]["isValid"])

    def test_bad_rows_raise(self):
        with self.assertRaises(ValueError):
            ptr.build_om_extensions([{"template": "/nodes/{}/translation", "type": "float3", "access": "rw", "extension": "X"}])
        with self.assertRaises(ValueError):
            ptr.build_om_extensions([{"template": "/extensions/X/a", "type": "nope", "access": "rw", "extension": "X"}])


if __name__ == "__main__":
    unittest.main()
