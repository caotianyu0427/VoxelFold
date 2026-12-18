"""Small, fully synthetic checks for the local segmentation pipeline.

Run from the project root with python -m unittest discover -s tests -p test_engine.py.
No model download or scan is required. The fake session tests plumbing only.
"""

from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

from native import engine


class FakeSession:
    """Bright voxels act as labels. The threshold travels through all windows."""

    def run(self, outputs, inputs):
        assert outputs == ["unet_prediction"]
        image = inputs["image"]
        assert image.shape == (1, 16, 16, 16, 1)
        assert image.dtype == np.float32
        bright = image[..., 0] > .5
        scores = np.zeros((*bright.shape, 33), dtype=np.float32)
        scores[..., 0] = ~bright
        scores[..., 14] = bright  # Left hippocampus is FreeSurfer ID 17.
        return [scores]


class EngineTest(unittest.TestCase):
    def predict_marker(self, source, basis):
        progress = []
        with patch.object(engine, "_session", return_value=FakeSession()), \
                patch.object(engine, "_PATCH", 16), patch.object(engine, "_DIVISOR", 4):
            labels = engine.predict(source, basis, "unused", progress.append)
        self.assertEqual(source.shape, labels.shape)
        self.assertEqual(labels.dtype, np.uint8)
        self.assertTrue(labels.flags.c_contiguous)
        self.assertTrue(any("tile" in s for s in progress))
        return labels

    def test_lps_to_ras(self):
        v = np.arange(8*10*12, dtype="f4").reshape((8, 10, 12))
        image, linear, offset = engine._prepare(v, np.eye(3))
        self.assertEqual(image.shape, (12, 10, 8))
        np.testing.assert_allclose(linear @ [4, 2, 3] + offset, [8, 7, 4])
        self.assertEqual(image[11, 9, 0], 0)
        self.assertEqual(image[0, 0, 7], 1)

    def test_sagittal_grid_with_reversed_slice_order(self):
        v = np.arange(8*10*12).reshape((8, 10, 12))
        basis = [[0, 0, -2], [1, 0, 0], [0, -1, 0]]
        image, linear, offset = engine._prepare(v, basis)
        self.assertEqual(image.shape, (16, 12, 10))
        np.testing.assert_allclose(linear @ [2, 3, 4] + offset, [4.5, 7, 6])

    def test_overlapping_tiles_and_cleanup(self):
        v = np.zeros((19, 21, 35), dtype="f4")
        v[3:13, 2:17, 2:32] = 1
        v[15:18, 16:19, 31:34] = 1
        original = v.copy()
        labels = self.predict_marker(v, np.eye(3))
        np.testing.assert_array_equal(original, v)
        expected = np.zeros_like(labels)
        expected[3:13, 2:17, 2:32] = 17
        np.testing.assert_array_equal(labels, expected)

    def test_anisotropic_oblique_roundtrip(self):
        v = np.zeros((11, 19, 26), dtype="f4")
        v[2:8, 4:12, 8:21] = 1
        c, s = np.cos(.29), np.sin(.29)
        basis = np.array([[c, -s, 0], [s, c, 0], [0, 0, 2]])
        labels = self.predict_marker(v, basis)
        np.testing.assert_allclose(np.argwhere(labels).mean(0), [4.5, 7.5, 14], atol=.4)
        self.assertTrue(np.all(labels[3:7, 5:11, 9:20] == 17))
        self.assertTrue(np.all(labels[:, :, :5] == 0))

    def test_invalid_inputs_and_sizes(self):
        x = np.arange(64).reshape(4, 4, 4)
        for bad in (np.eye(2), np.full((3,3), np.nan), np.ones((3,3)), 15*np.eye(3)):
            with self.assertRaises(ValueError):
                engine._prepare(x, bad)
        for bad in (x[0], np.zeros_like(x), x * np.nan, np.broadcast_to(1, (1024,)*3)):
            with self.assertRaises(ValueError):
                engine._prepare(bad, np.eye(3))
        with self.assertRaises(ValueError):
            engine._pad(np.broadcast_to(1, (256, 384, 384)))
        with self.assertRaisesRegex(ValueError, "No brain"):
            engine._cleanup(np.zeros_like(x), np.zeros_like(x, dtype=bool))

    def test_invalid_model_fails_before_loading_runtime(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "bad.onnx"
            path.write_bytes(b"wrong")
            with patch.object(engine, "BYTES", 5), self.assertRaisesRegex(ValueError, "verification"):
                engine._session(path)

    def test_channel_order(self):
        self.assertEqual(len(engine.IDS), 33)
        self.assertEqual((engine.IDS[14], engine.IDS[16], engine.IDS[29]), (17, 24, 53))


if __name__ == "__main__":
    unittest.main()
