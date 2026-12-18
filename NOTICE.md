# Credits and terms

## VoxelFold code

Permission is granted to use, copy, modify and redistribute the original VoxelFold application code free of charge, with this notice retained. The software is provided as is, without warranty. It is intended for education and visualization. The following third-party materials have their own terms.

## Portable AI

The bundled `src/weights.js` and its copy in the viewer are an adaptation for noncommercial educational use. Keep these credits and the noncommercial restriction when distributing the model or the combined viewer.

Source: [SPM12, Neuromorphometrics maximum-probability atlas v1.0](https://github.com/spm/spm12/tree/main/tpm), MICCAI 2012 Grand Challenge and Workshop on Multi-Atlas Labeling. The [original metadata](https://raw.githubusercontent.com/spm/spm12/main/tpm/labels_Neuromorphometrics.xml) specify Creative Commons Attribution-NonCommercial (CC BY-NC) without a version number.

MRI scans originate from the [OASIS project](https://www.oasis-brains.org/). The labeled data were “provided by Neuromorphometrics, Inc. (http://Neuromorphometrics.com/) under academic subscription”. Retain these acknowledgments in publications.

Changes include pooling anatomical labels, assigning nearby white matter, generating simulated contrasts and fitting a compact neural network. Original template images, original label volumes and participant scans are excluded. The source organizations have not validated this implementation.

## Optional native inference

The [SynthSeg](https://github.com/BBillot/SynthSeg) 2.0 model is downloaded separately. The [QSMxT ONNX model card](https://huggingface.co/qsmxt/qsm-onnx-weights) lists Apache 2.0 for the export. Its weights and third-party Python distributions are not bundled. Review their terms at the sources listed in [setup](native/SETUP.md).

- Billot et al. [SynthSeg](https://doi.org/10.1016/j.media.2023.102789). Medical Image Analysis 86 (2023).
- Billot et al. [Robust machine learning segmentation for large-scale analysis of heterogeneous clinical brain MRI datasets](https://doi.org/10.1073/pnas.2216399120). PNAS 120 (2023).
