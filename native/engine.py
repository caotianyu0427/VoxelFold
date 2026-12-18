"""Local CPU inference for the non-robust SynthSeg 2.0 segmentation network.

See https://huggingface.co/qsmxt/qsm-onnx-weights for the ONNX export,
https://github.com/BBillot/SynthSeg for the reference fast pipeline, and
https://github.com/astewartau/QSM.rs for label order and windowing details.
This implementation uses overlapping windows and true oblique resampling.
Its estimates can differ from the full-volume reference. For education only.
"""

import hashlib
import math
import os
from pathlib import Path

import numpy as np
from scipy import ndimage

MODEL_URL = "https://huggingface.co/qsmxt/qsm-onnx-weights/resolve/main/synthseg-2.0.onnx"
SHA256 = "c0a09b745d50527fceb36f2a6876991a8e41a11b3daa6eb1aa368c69a96d76d1"
BYTES = 52_998_426

# Output channels in order, including the general CSF class (24) added in 2.0.
IDS = (0, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 24,
       26, 28, 41, 42, 43, 44, 46, 47, 49, 50, 51, 52, 53, 54, 58, 60)
_PATCH = 128
_DIVISOR = 32


def _session(model_path):
    """Verify the exact bytes consumed by ORT before parsing a graph."""
    with Path(model_path).open("rb") as f:
        model = f.read(BYTES + 1)
    if len(model) != BYTES or hashlib.sha256(model).hexdigest() != SHA256:
        raise ValueError("Model verification failed. Run setup again to restore SynthSeg 2.0.")
    import onnxruntime as ort
    ort.disable_telemetry_events()
    options = ort.SessionOptions()
    options.intra_op_num_threads = min(os.cpu_count() or 1, 6)
    options.inter_op_num_threads = 1
    options.enable_cpu_mem_arena = False
    options.log_severity_level = 3
    return ort.InferenceSession(model, sess_options=options, providers=["CPUExecutionProvider"])


def _prepare(volume, matrix_lps):
    """Return 1 mm RAS XYZ data and the native ZYX to RAS index transform."""
    native = np.asarray(volume)
    if native.ndim != 3 or min(native.shape) < 2 or native.dtype.kind not in "iuf":
        raise ValueError("Supply one 3D grayscale MRI volume.")
    if native.size > 128 * 1024**2 or max(native.shape) > 2048:
        raise ValueError("This volume exceeds the local inference size limit.")
    basis = np.asarray(matrix_lps, dtype=np.float64)
    if basis.shape != (3, 3) or not np.isfinite(basis).all():
        raise ValueError("A finite 3 by 3 LPS orientation matrix is required.")
    # Matrix columns follow X, Y, Z. Array dimensions follow Z, Y, X.
    transform = np.diag([-1., -1., 1.]) @ basis[:, ::-1]
    spacing = np.linalg.norm(transform, axis=0)
    if (min(spacing) < 0.1 or max(spacing) > 10.001
            or abs(np.linalg.det(transform / spacing)) < 0.9):
        raise ValueError("Invalid orientation or unsupported MRI voxel spacing.")
    # Project the complete voxel bounding box, including oblique corners.
    # The world origin cancels because input and output share a volume center.
    dims = np.ceil(np.abs(transform) @ native.shape - 1e-6).astype(int)
    if min(dims) < 2 or max(dims) > 512 or math.prod(dims) > 56 * 1024**2:
        raise ValueError("The physical field of view exceeds the 1 mm inference limits.")
    center = (np.asarray(native.shape) - 1) * 0.5
    offset = (dims - 1) * 0.5 - transform @ center
    inverse = np.linalg.inv(transform)
    source = np.asarray(native, dtype=np.float32)
    if not np.isfinite(source).all() or source.min() == source.max():
        raise ValueError("The MRI must contain finite, varying intensities.")
    if np.any(spacing < 1.0):
        source = ndimage.gaussian_filter(source, np.where(spacing < 1., .25 / spacing, 0.))
    image = ndimage.affine_transform(
        source, inverse, -inverse @ offset, output_shape=tuple(dims),
        order=1, mode="grid-constant", cval=0., prefilter=False,
    )
    low, high = np.percentile(image, (0.5, 99.5))
    if not np.isfinite(high - low) or high <= low:
        raise ValueError("Not enough intensity variation for segmentation.")
    image -= low
    image /= high - low
    if not np.isfinite(image).all():
        raise ValueError("Cannot normalize MRI intensities.")
    np.clip(image, 0., 1., out=image)
    return image, transform, offset


def _pad(image):
    dims = np.array(image.shape)
    target = np.maximum(_PATCH, ((dims + _DIVISOR - 1) // _DIVISOR) * _DIVISOR)
    # Limit the rolling buffer to approximately 1.7 GiB plus one CPU U-Net.
    if math.prod(target) > 36 * 1024**2 or target[1] * target[2] > 102400:
        raise ValueError("This MRI covers too large a field of view for local processing.")
    before = (target - dims) // 2
    after = target - dims - before
    valid = tuple(slice(a, a + b) for a, b in zip(before, dims))
    return np.pad(image, list(zip(before, after))), valid


def _starts(length):
    """Keep each patch aligned with the four 2x pooling levels."""
    last = length - _PATCH
    starts = list(range(0, last + 1, _PATCH // 2))
    if starts[-1] != last:
        starts.append(last)
    return starts


def _infer(image, session, progress):
    """Blend overlapping predictions in a rolling slab of posterior scores."""
    p = _PATCH
    xs, ys, zs = map(_starts, image.shape)
    count = len(xs) * len(ys) * len(zs)
    axis = (np.arange(p, dtype=np.float32) - (p - 1) / 2) / (p / 8)
    bell = np.exp(-0.5 * axis**2)
    weight = bell[:, None, None] * bell[None, :, None] * bell[None, None, :]
    scores = np.zeros((p, *image.shape[1:], len(IDS)), np.float32)
    mass = np.zeros(scores.shape[:-1], np.float32)
    ids = np.asarray(IDS, dtype=np.uint8)
    labels = np.zeros(image.shape, np.uint8)
    foreground = np.zeros(image.shape, bool)
    tile = 0
    for k, x in enumerate(xs):
        for y in ys:
            for z in zs:
                tile += 1
                progress(f"Segmenting MRI on this computer (tile {tile} of {count})")
                patch = np.ascontiguousarray(image[x:x+p, y:y+p, z:z+p])
                output, = session.run(["unet_prediction"], {"image": patch[None, ..., None]})
                if output.shape != (1, p, p, p, len(IDS)) or not np.isfinite(output).all():
                    raise ValueError("The model returned invalid segmentation scores.")
                probs = output[0]
                ndimage.gaussian_filter(probs, (.5, .5, .5, 0), output=probs, mode="nearest")
                probs *= weight[..., None]
                scores[:, y:y+p, z:z+p] += probs
                mass[:, y:y+p, z:z+p] += weight
                del probs, output

        # Only finalize planes to which no later window contributes.
        step = xs[k+1] - x if k + 1 < len(xs) else p
        slab = scores[:step]
        best = np.argmax(slab, axis=-1)
        peak = np.take_along_axis(slab, best[..., None], axis=-1)[..., 0]
        # SynthSeg fast mode uses 0.25 for total foreground and 0.2 per class.
        foreground[x:x+step] = slab[..., 0] < .75 * mass[:step]
        best[peak <= .2 * mass[:step]] = 0
        labels[x:x+step] = ids[best]
        if step < p:
            # Copy in nonoverlapping sections to avoid a full temporary slab.
            for i in range(0, p - step, step):
                n = min(step, p - step - i)
                scores[i:i+n] = scores[i+step:i+step+n]
                mass[i:i+n] = mass[i+step:i+step+n]
            scores[p-step:] = 0
            mass[p-step:] = 0
    return labels, foreground


def _cleanup(labels, foreground):
    components, count = ndimage.label(foreground)
    if count:
        biggest = 1 + np.argmax(np.bincount(components.ravel())[1:])
        labels[components != biggest] = 0
    if not count or not labels.any():
        raise ValueError("No brain mask was found. Check that the MRI covers the whole brain.")
    return labels


def predict(volume_zyx, matrix_lps, model_path, progress=print):
    """Predict FreeSurfer IDs on the native grid as a C-contiguous uint8 array.

    Supply voxel steps dx, dy and dz as the columns of matrix_lps in mm.
    progress receives English status strings. No files are written or fetched.
    """
    progress("Resampling MRI to a 1 mm RAS grid")
    image, transform, offset = _prepare(volume_zyx, matrix_lps)
    padded, valid = _pad(image)
    del image
    progress("Verifying the local SynthSeg 2.0 model")
    labels, foreground = _infer(padded, _session(model_path), progress)
    del padded
    progress("Cleaning labels and restoring the original MRI grid")
    cleaned = _cleanup(labels[valid], foreground[valid])
    native = ndimage.affine_transform(
        cleaned, transform, offset, output_shape=np.shape(volume_zyx),
        order=0, mode="grid-constant", cval=0, prefilter=False,
    )
    if not native.any():
        raise ValueError("No labels overlap the original MRI grid.")
    return native
