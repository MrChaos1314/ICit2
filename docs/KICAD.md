# KiCad footprint and 3D matching

Open a component's **Files & CAD** tab. The matching section proposes footprints from a bundled index of the official KiCad 10.0.6 libraries: **15,450 footprints** and **18,101 symbol-to-footprint associations**. Suggestions and name searches work offline. Select a candidate and click **Fetch footprint + 3D models**, then **Save component** to embed the files and their match assessments into the encrypted inventory.

The download uses the chosen footprint's actual model references, including models with different names shared by several footprints. It does not guess a model filename. Downloads use the versioned official GitLab libraries. Re-fetching identical bytes reuses the attachment, and an existing manual assessment is preserved. If a model is missing or unavailable, the footprint can still be saved and the missing model is reported. No automatic network fetching occurs when opening the app, editing a component, or loading the offline index. Browser download restrictions can still require using the desktop app.

## What the labels mean

- **1:1 library match**: the component's part number (or name when no part number is present) exactly matches a KiCad symbol with an assigned footprint. Multiple different associations or a conflicting stored package prevent an exact label. A model inherits this association only when it is explicitly referenced by that footprint without a non-default transform. This is evidence from KiCad's library; it is not a physical inspection of your part.
- **Nearest match**: a package/name-based suggestion, an ambiguous/conflicting library association, or a model requiring a transform. Check pin count and numbering, pad pitch, body size, exposed pads, and height against the component's datasheet. A family such as SOIC-8 can have several different bodies.
- **1:1 — verified**: you selected **1:1 — checked against datasheet** for that particular file. Footprints and 3D models can be assessed independently. Choosing Nearest or Unverified reverses that assessment.
- **Unverified**: no assessment exists, or the component's part number/name, manufacturer, or package changed after assessment. Existing local files are retained.

Library resource buttons display **1:1**, **≈**, or **?**. Their hover labels explain the file assessments. For several files in one category, the summary uses the least-certain assessment. Full labels and the basis appear in the media viewer and file list. The source link is retained with a downloaded file's assessment.

Model paths are restricted to the official KiCad model-library variables and directories. Local filesystem paths, arbitrary URLs, and traversal paths in a footprint are not fetched. Legacy WRL references are resolved to the corresponding STEP name; a missing STEP is reported. Up to eight distinct model references are fetched per footprint, within the existing 20 MB per-file limit. Files with model offsets/scaling/rotation remain nearest matches; the viewer shows the standalone model, while the downloaded footprint retains its transforms.

## Updating the offline index

The index contains names and resolved symbol-to-footprint associations, not the full geometry libraries. It is generated only from an official library installation, never the user's inventory or custom libraries:

```sh
python3 scripts/build-kicad-index.py /usr/share/kicad --version 10.0.6
```

When changing the library release, update `KICAD_VERSION` in `src/lib/kicad-matching.js` and versioned symbol/footprint URLs in `src/lib/suppliers.js`, then rebuild. The current source installation is the Arch `kicad-library` 10.0.6-1 package. Generic symbols without a default footprint do not provide exact part associations; package suggestions remain available. The top twelve matching candidates are shown; refine the search to find other names.

Sources: [official KiCad libraries](https://gitlab.com/kicad/libraries), [model-reference conventions](https://klc.kicad.org/footprint/f9/f9.3/), and [library license](https://www.kicad.org/libraries/license/). The derived index is attributed to the KiCad library contributors and distributed under CC-BY-SA 4.0 with the KiCad library exception; the included notice is in `public/licenses/kicad-libraries.txt`.
