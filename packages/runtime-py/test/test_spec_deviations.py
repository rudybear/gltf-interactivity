# Regression tests for ObjectModel.adoc deviations found by the gltf-cts suite
# (`*.length` of absent arrays, static-matrix nodes, escaped template parameter
# ids). Run: PYTHONPATH=../src/py python3 -m unittest test_spec_deviations
# (spec-deviations.test.ts runs it under vitest).
import unittest

from gltfi_runtime.engine import Engine

MATRIX = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 4, 5, 1]


def probe(gltf, body):
    out = {}

    def setup(rt):
        rt.on_start(lambda: body(rt, out))

    Engine(setup, gltf=gltf).start()
    return out


class SpecDeviations(unittest.TestCase):
    def test_absent_array_lengths_are_valid_zero(self):
        gltf = {"nodes": [{"children": [1]}, {}]}
        for p in ["/skins.length", "/animations.length", "/cameras.length", "/materials.length", "/meshes.length", "/scenes.length", "/nodes/1/children.length"]:
            out = probe(gltf, lambda rt, o, p=p: o.update(r=rt.ptr_get(p, "int")))
            self.assertEqual(out["r"], {"value": 0, "isValid": True}, p)
        out = probe(gltf, lambda rt, o: o.update(a=rt.ptr_get("/nodes.length", "int"), b=rt.ptr_get("/nodes/9/children.length", "int")))
        self.assertEqual(out["a"], {"value": 2, "isValid": True})
        self.assertFalse(out["b"]["isValid"])

    def test_matrix_only_node(self):
        gltf = {"nodes": [{"matrix": list(MATRIX)}]}

        def body(rt, o):
            o["t"] = rt.ptr_get("/nodes/0/translation", "float3")
            o["r"] = rt.ptr_get("/nodes/0/rotation", "float4")
            o["s"] = rt.ptr_get("/nodes/0/scale", "float3")
            o["set_t"] = rt.ptr_set("/nodes/0/translation", "float3", [7.0, 8.0, 9.0])
            o["set_r"] = rt.ptr_set("/nodes/0/rotation", "float4", [0.0, 0.0, 0.0, 1.0])
            o["back"] = rt.ptr_get("/nodes/0/translation", "float3")

        out = probe(gltf, body)
        self.assertEqual(out["t"], {"value": [3.0, 4.0, 5.0], "isValid": True})
        self.assertFalse(out["r"]["isValid"])
        self.assertFalse(out["s"]["isValid"])
        self.assertTrue(out["set_t"])
        self.assertFalse(out["set_r"])
        self.assertEqual(out["back"], {"value": [7.0, 8.0, 9.0], "isValid": True})

    def test_plain_node_keeps_defaults(self):
        out = probe({"nodes": [{}]}, lambda rt, o: o.update(t=rt.ptr_get("/nodes/0/translation", "float3")))
        self.assertEqual(out["t"], {"value": [0.0, 0.0, 0.0], "isValid": True})

    def test_escaped_template_parameter_ids(self):
        gltf = {"nodes": [{}, {"translation": [1, 2, 3]}]}
        out = probe(gltf, lambda rt, o: o.update(
            a=rt.ptr_get("/nodes/[my~1index]/translation", {"my/index": 1}, "float3"),
            b=rt.ptr_get("/nodes/[a~0b]/translation", {"a~b": 1}, "float3")))
        self.assertEqual(out["a"], {"value": [1, 2, 3], "isValid": True})
        self.assertEqual(out["b"], {"value": [1, 2, 3], "isValid": True})


if __name__ == "__main__":
    unittest.main()
