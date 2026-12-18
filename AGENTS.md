# VoxelFold contributor checks

- When changing an input reader, run the matching synthetic tests and the integration test. Verify rejection of mismatched geometry and exclusion of patient metadata.
- When changing a model, document the data source, license, preprocessing, class order and limitations. Separate real inference results from simulated transport tests.
- When editing browser code, rebuild the standalone viewer and run all Node suites. Confirm the offline policy and the desktop token placeholder in the generated file.
- When packaging a release, include only reviewed source, tests, generic model weights, launchers, documentation and the generated viewer. Inspect the archive for scans, screenshots, derived patient data, secrets and local paths. All public material must be in English.
- Before publishing or transferring a study, confirm destination and authorization. A valid release has no personal examples.
