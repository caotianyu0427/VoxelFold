# VoxelFold 0.2.0 verification

Build date 2026-12-18. Educational preview. The tested host was an Apple silicon Mac with Node.js 25.6.1. The test harness used the bundled worker, synthetic scans and an in-memory DOM with a software renderer. No patient data are included in the test fixtures.

## Passed

- Built the single-file viewer with no external browser dependencies. Checked English UI strings, unique element IDs, offline connection policy and desktop placeholder substitution.
- Ran all eleven Node suites. They include 18 synthetic worker jobs, 120 NIfTI assertions, 14,019 plane orientation checks and 6,924 slice-to-texture checks. Coverage includes reader bounds, series grouping, malformed inputs, rotated grids, reflected coordinates, image masks, overlays, clipping, GLB materials and binary STL geometry.
- Exercised the actual portable network on a synthetic MRI after dropping the preset labels. Checked all 15 regions, laterality, names, material colors, AI provenance, label grid round trip, TSV, preset visibility, search, cancel, rebuild and missing geometry. Reran the CPU training script from the pinned public label volume and compared the weights byte for byte.
- Tested portable processing on a local FLAIR volume and a public average T1 reference. Both yielded a colored 15-layer GLB. The initial T1 candidate exceeded the coverage limit. The current implementation retries a broad, bright candidate once, then applies the same coverage checks. The scan boundary warning still applies. These exercises check operation only. No independent accuracy reference was available.
- Ran 14 Python unit tests including the built HTML response, request authorization, shape bounds, malformed bodies, oblique volume transforms, patch blending, component cleanup and fake model outputs. Ran shell syntax checks and reviewed the setup paths. Model size and SHA-256 were cross-checked against the QSMxT model card.
- An independent code review covered the loopback service, inference module and setup. Integrated the launcher marker, distinct native timeout, error filtering, telemetry control and cancellation notice. The smoke test uses the compiled HTML.

## Remaining validation

- The host did not have the SynthSeg weights or ONNX Runtime. Desktop tests used synthetic predictions. No real ONNX session, network download, real browser, live loopback transaction, GPU path or Windows installation was exercised.
- Before promoting the desktop build beyond preview, verify first launch, cached offline relaunch, side labels and overlay alignment in a supported desktop browser with actual weights. Use consented reference scans with independently reviewed annotations. Compare small structures and tile boundaries against the reference implementation.
- There is no clinical validation. The software must not guide clinical decisions. Mesh smoothing, coarse sampling, partial coverage, signal artifacts and spatial priors can all change boundaries.
