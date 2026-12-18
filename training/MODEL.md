# Portable AI model card

**Use.** Provide an immediate approximate 3D illustration of major adult brain territories in a browser. This model has no clinical validation. Do not use it for pathology detection, morphometry, treatment decisions, surgical planning or fine anatomical labeling.

## How it works

1. The reader checks geometry and physical spacing. The estimator samples a volume of at most 200 cells along its longest axis. A signal threshold, distance transforms and connected components give a provisional brain mask. A broad coverage check can suppress estimates. This check cannot establish that an image is a brain.
2. The model takes five features per candidate voxel. They are the absolute left-right offset and signed posterior and superior offsets standardized by foreground moments, signal relative to foreground median and a local signal average. Three dense layers (5 → 28 → 24 → 8) with ReLU hidden activations produce eight scores.
3. Labels pool four lobar territories, deep cerebral tissue, cerebellum, brainstem and lateral ventricles. Signed position in LPS assigns paired structures to left or right. The midline is estimated from the foreground mean. The model omits small islands and limits ventricular labels to low-signal locations. Labels are returned to the original grid by nearest-neighbor sampling.
4. Meshes are interpolated and smoothed representations of these labels. Fine viewing options cannot restore lost resolution. The model does not implement deformable registration or an individual sulcal atlas.

## Training and limitations

Training uses one [population label atlas](https://github.com/spm/spm12/blob/main/tpm/labels_Neuromorphometrics.nii) with synthetic noise and dark-fluid intensity variation. It uses no personal MRI or manually selected coordinates. The training script pools both hemispheres and propagates nearby territories through cerebral white matter. Some areas cross traditional anatomical boundaries. The helper estimates broad territories, including tissue beneath the cortex.

No independent subject-level accuracy benchmark is available. Agreement on the training atlas measures fit to the same template only. Spatial features dominate. The method can produce convincing false labels in unusual anatomy. The brainstem, inferior temporal regions, medial structures and ventricular boundaries are particularly sensitive to pose, intensity and mask leakage. Do not apply to children, non-brain anatomy, severe distortion, postoperative scans, markedly rotated scans or partial acquisitions. Bright-fluid T2 is outside the portable training design.

## Reproduce

Review [the noncommercial terms](../NOTICE.md) first. Obtain the unmodified atlas above from SPM12. Its Git blob SHA-1 is `d46d250a248b875743cc79cd0e8caf2594bcd696`. The script verifies this digest before reading it. Keep the input outside the source tree.

In a separate Python 3.12 environment with NumPy 2.4.2, SciPy 1.17.1 and PyTorch 2.11.0, run the following from the project directory. Neither Python nor PyTorch is needed to open the portable viewer.

```sh
python training/train.py /path/to/labels_Neuromorphometrics.nii src/weights.js
node build.cjs
node tests/ai.cjs
```

The CPU training script uses seed 425, two threads and 2,700 minibatches. Floating-point libraries and CPU architectures can change final values. The shipped weights provide a fixed inference baseline.
