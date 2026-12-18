# Local AI setup

This optional mode adds named, colored brain structures to VoxelFold. It runs SynthSeg 2.0 on your computer's CPU. A GPU and a cloud account are unnecessary. The standalone `index.html` remains available without Python.

## Start the viewer

1. Extract the entire package to a local folder. Keep the launchers, `index.html` and the `native` folder together.
2. Use 64-bit CPython 3.11 or 3.12 with `venv` and `ensurepip`. If needed, get Python from [python.org](https://www.python.org/downloads/) or your Linux distribution. The launcher uses an existing Python installation.
3. Run the launcher below. On first use, read the download prompt and enter **y** to continue. Pressing Return declines setup.
4. Keep the terminal open. If the browser does not open automatically, copy the printed `http://127.0.0.1:…/` address into a browser on this computer. Import a brain MRI in this tab.
5. Press **Ctrl+C** in the terminal to stop the local service, then close the browser tab. Use the same launcher next time.

| Computer | Launcher | Terminal alternative from the extracted folder |
| --- | --- | --- |
| macOS 13 or newer, Apple silicon or Intel | Double-click `Launch-Mac.command` | `sh ./Launch-Mac.command` |
| Windows x64 | Double-click `Launch-Windows.cmd` | `py -3.12 -I -B native\setup.py` |
| Linux x86-64 or ARM64, glibc 2.27 or newer | Run `launch-linux.sh` in a terminal | `sh ./launch-linux.sh` |

Use `py -3.11` for Python 3.11 on Windows. If the Mac or Linux launcher cannot find your interpreter, run `python3.12 -I -B native/setup.py` or substitute `python3.11`. Review the package source before running it. Follow your operating system's security guidance if a launcher is blocked.

## Downloads and privacy

Setup creates a private Python environment for the current user. It requires no administrator privileges and leaves the system Python packages unchanged. It installs the exact prebuilt wheels listed in [requirements.txt](requirements.txt) from [PyPI](https://pypi.org/) and its file host, verifies their SHA-256 hashes and checks package dependencies. The main packages are NumPy 2.2.6, SciPy 1.15.3 and ONNX Runtime 1.22.1.

Setup downloads [synthseg-2.0.onnx](https://huggingface.co/qsmxt/qsm-onnx-weights/resolve/main/synthseg-2.0.onnx) from Hugging Face and its HTTPS file hosts. It checks the following values before replacing the local model and checks the model again on every launch.

| Check | Expected value |
| --- | --- |
| Size | 52,998,426 bytes |
| SHA-256 | `c0a09b745d50527fceb36f2a6876991a8e41a11b3daa6eb1aa368c69a96d76d1` |

These downloads disclose ordinary network information such as your IP address to the hosts. No scan is required for setup. With the verified model and a working environment in place, the launcher can start offline. A changed dependency list, a different Python version or missing files may trigger a new consent prompt.

The browser sends image data to the local service on `127.0.0.1` for inference. Keep the service private to your computer. Do not forward its port. Treat screenshots, scans and exported models as potentially identifying.

## Repair or remove

If setup fails, check your Python version, available disk space and access to the download hosts. On Linux, check that your Python includes the matching `venv` package. If a checksum fails, retry with a trusted release. Keep the integrity checks enabled.

Stop the service before removing anything. The following folders contain the optional runtime and downloaded model. Rename the applicable folder to keep a backup, or remove it to uninstall the optional runtime for this user. The folder is shared across copies of VoxelFold. Running the launcher again offers a fresh installation.

| System | Local installation folder |
| --- | --- |
| macOS | `~/Library/Application Support/VoxelFold/native` |
| Windows | `%LOCALAPPDATA%\VoxelFold\native` |
| Linux | `~/.local/share/VoxelFold/native` |

To remove the viewer too, remove the extracted application after saving any exports you wish to keep.

## Model and credits

VoxelFold uses the [QSMxT ONNX conversion](https://huggingface.co/qsmxt/qsm-onnx-weights) of [SynthSeg 2.0](https://github.com/BBillot/SynthSeg). The model card identifies these weights as [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0), consistent with the [author's clarification](https://github.com/BBillot/SynthSeg/issues/114). The application downloads the weights separately. Python packages retain their respective licenses.

The graph is the standard segmentation network with 33 channels including background. It excludes the separate robust, cortical parcellation and quality-control networks. VoxelFold applies its own resampling and overlapping inference windows. Results can differ from the reference implementation. Inspect the overlays against the original slices. These estimates are for education and visualization only and cannot establish a diagnosis.

Please acknowledge both papers when using the model in research.

- Billot et al. [SynthSeg](https://doi.org/10.1016/j.media.2023.102789). Medical Image Analysis 86, 102789 (2023).
- Billot et al. [Robust segmentation of heterogeneous brain MRI](https://doi.org/10.1073/pnas.2216399120). PNAS 120(9), e2216399120 (2023).
