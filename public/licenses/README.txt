ICit2 offline media viewer dependencies

Three.js 0.186.1 (MIT): https://github.com/mrdoob/three.js
PDF.js 6.3.289 (Apache-2.0): https://github.com/mozilla/pdf.js
occt-import-js 0.0.23 (LGPL-2.1): https://github.com/kovacsv/occt-import-js

The unmodified occt-import-js JavaScript and WebAssembly distribution is provided
through its pinned npm package. Its source, OpenCascade build references, and
build scripts are also included in that package and the linked repository.
The installed package is node_modules/occt-import-js. The WASM remains a separate
file in dist/assets; npm run build rebuilds the client after a library replacement.
No preview library sends inventory files to a rendering service.

License texts are included alongside this notice. Package versions and archive
integrity hashes are recorded in package-lock.json.
