# VoxelFold

Turn an adult brain MRI into an interactive, color-coded 3D model on your own computer. Explore slices, isolate regions and export surfaces. Version 0.2.0 is an educational preview. It cannot diagnose disease or guide treatment, surgery or quantitative measurements.

**[Open VoxelFold in your browser](https://caotianyu0427.github.io/VoxelFold/)** · [Get the offline HTML](https://github.com/caotianyu0427/VoxelFold/raw/refs/heads/main/index.html) · [Download the source and desktop launcher](https://github.com/caotianyu0427/VoxelFold/archive/refs/heads/main.zip)

## Start here

1. Open the web app in a current desktop browser, or download the standalone HTML and open it offline. In the full package, open **index.html**. A file preview inside a messaging app may block scripts.
2. Choose **Open MRI** and select a structural brain scan. Use one 3D NIfTI-1 file, a multi-frame DICOM, a folder of DICOM slices or one ZIP containing the series. If several series are present, choose one. Drag and drop also works.
3. Wait for the local worker. A supported scan opens with named surfaces, colors and the original slice viewer. No account, registration or cloud AI is needed. For a test with no personal data, choose **Try AI on this demo**.

The initial six-layer illustration is a mathematical phantom. Its preset labels are discarded when running the AI demo. The page always identifies simulated data.

## Choose the method

| Mode | Best use | What appears |
| --- | --- | --- |
| Portable AI, default when opening the HTML | Full adult T1 or dark-fluid FLAIR, with known orientation and millimeter scale | Up to 15 approximate territories. Left and right frontal, parietal, temporal and occipital lobes, deep cerebral tissue, cerebellum and lateral ventricles, plus the brainstem |
| SynthSeg 2.0, default with the [desktop launcher](native/SETUP.md) | Full structural brain scans, including T1, T2 or FLAIR | Up to 32 foreground classes, including left and right hippocampus, amygdala, thalamus, caudate, cerebral white matter, cortical tissue and fluid spaces |
| Head estimate | Exploring the outer head and inner tissue candidate | Adjustable intensity and connectivity estimates |
| Intensity | Other anatomy or a manual signal threshold | A single intensity surface |
| Add label map | A previously segmented image on exactly the same grid | Up to 128 integer IDs, displayed with generic names |

**These estimates differ in scope.** Portable AI uses a small neural network trained on one population atlas, with simulated dark-fluid signals. Tissue extraction and signal features depend on the scan. A strong spatial prior determines much of the lobe layout. Territories include nearby white matter. The model does not trace individual cortical folds or reliably separate small nuclei. A plausible-looking model can be anatomically wrong. See the [model card](training/MODEL.md).

**Experimental desktop preview.** The optional desktop edition uses a separate, pretrained CPU model. This integration has been tested with simulated predictions. Verification with the actual ONNX weights is still pending. It does not promise the same regional definitions or exact parity with the reference pipeline. For first use, extract the ZIP, install 64-bit Python 3.11 or 3.12 if needed and follow [local setup](native/SETUP.md). Start the Mac, Windows or Linux launcher. Review the one-time download prompt. After successful installation, the cached runtime and model support offline use. The server binds to this computer only.

## Explore and export

- Drag to orbit, right-drag to pan and scroll to zoom. Double-click to fit. Use the view buttons for fixed orientations.
- Choose **Left**, **Right**, **Deep** or **Fluid** for a group. **Show all** restores visibility, including general CSF in SynthSeg mode. The search box filters the list. Select **Solo** to isolate a layer and **Back** to restore the previous view.
- On a slice, click a voxel to see its anatomical name, then click the name to isolate it. Scroll to move through slices. **Clip at slice** reveals a cut plane. Turn off the overlay to check the underlying scan.
- Choose **Reconstruction** to switch methods or mesh detail. The mesh resolution does not improve the underlying labels. A replacement label map clears AI provenance. Removing that map returns to the head estimate.
- Choose **Export** and select GLB for named, colored surfaces or binary STL for visible triangles in millimeters. Clipping is a viewing tool. It does not trim exported geometry. STL has no colors and does not unite overlapping surfaces into a printable solid.
- AI mode also exports all labels as a NIfTI-1 file and an English TSV legend with IDs and current colors. These include hidden labels. The label file uses the source grid and spatial transform. The GLB uses meters, centered model coordinates and Y up. Do not use the GLB for image registration.

## Check the input and results

Use the entire adult brain, minimal motion and one acquisition. An isolated screenshot or single slice is insufficient. The viewer limits imports to 256 MiB and 4,096 files, with up to 50,331,648 voxels. It supports scalar 3D NIfTI-1 (.nii or .nii.gz), common monochrome MR DICOM including supported multi-frame files and ordinary ZIP files. Convert unsupported compressed DICOM to an uncompressed format locally. Time series, diffusion stacks, localizers and non-brain images are unsuitable for AI mode.

The portable coverage check can reject skull-stripped, partial or atypical images. Recognized T2 or PD DICOM scans skip portable predictions. A NIfTI header does not establish the image contrast. Check the sequence yourself. A skipped study may show an intensity estimate or slices only, with a warning. Warnings about scan boundaries mean that surfaces can be capped. Oblique images use the nearest orientation labels. Left and right follow the header. Check the acquisition before relying on them.

## Privacy and sharing

GitHub Pages serves the web app. Loading the page or following a download link creates ordinary web requests. **Scans stay on your computer.** The standalone file is self-contained. Its network policy disables outgoing connections. The desktop page passes numerical MRI intensities and grid steps to the local CPU process. Do not forward the local port. Installation downloads packages and weights before any MRI is needed. The application has no analytics, cloud inference, scan storage or user accounts. A browser or operating system can retain downloads and recent file history. Clear the study, close the tab and stop any launcher to end your session. Cancellation closes the browser job. A CPU request already running can finish in the background.

**Share the web link, generic HTML or repository ZIP. Never post scans, real study screenshots or exported anatomy in GitHub issues.** Personal images, surface shapes and label grids may identify a person even when header fields are omitted. The release includes no participant scans, patient-specific results or remote services. Keep the [attribution and use terms](NOTICE.md) with any copy. The bundled educational model is for noncommercial use.

## Build and test

The browser source lives in `src/`. The release includes the built HTML. No package installation is needed to build it with a recent Node.js (tested with Node 25). Run these commands from the extracted project directory.

```sh
node build.cjs
for suite in tests/*.cjs; do node "$suite" || exit 1; done
python3 -B -m unittest discover -s tests
```

The Python tests need NumPy and SciPy. They use synthetic image data and fake inference sessions. See [verification notes](records/verification.md) for what was actually tested. Training the small portable network is optional. Use the [training instructions](training/MODEL.md) if you wish to reproduce it. To restore a known build, re-extract the original package. No database migration is required.
