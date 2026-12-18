# VoxelFold 0.2.0

The deliverable is an English-only portable viewer plus an optional local CPU extension, for free noncommercial education. A user can import a full brain MRI, review colored estimates against the image and export a layered 3D model. A synthetic demo supports exploration without private data. Each segmentation method has its own names, assumptions and evidence.

The public source lives on the main branch. GitHub Pages serves the compiled viewer from the gh-pages branch. Only the portable model runs on the site. The optional desktop CPU pipeline remains an experimental local workflow with simulated inference tests. Keep all studies and derivatives separate from the repository.

To update the website, build the viewer, run all suites, inspect the output, and publish only the verified index.html, NOTICE.md and .nojekyll marker to the site branch. Check the published page and synthetic demo. To recover from a failed update, restore the last verified site tree in a new commit. If private information is suspected, disable the site and notify the maintainer immediately. Never submit an MRI to reproduce a bug.
