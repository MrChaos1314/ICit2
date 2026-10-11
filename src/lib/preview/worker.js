import { kicadPreview } from './kicad';

self.onmessage = async ({ data: { file, options } }) => {
  try {
    if (file.data.length > 20 * 1024 * 1024)
      throw new Error('Preview is limited to 20 MB per file.');
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext.startsWith('kicad_')) {
      self.postMessage({ result: kicadPreview(new TextDecoder().decode(file.data), options) });
      return;
    }
    let meshes = [];
    if (['step', 'stp', 'iges', 'igs', 'brep'].includes(ext)) {
      const [{ default: init }, { default: wasmUrl }] = await Promise.all([
        import('occt-import-js'),
        import('occt-import-js/dist/occt-import-js.wasm?url'),
      ]);
      const occt = await init({ locateFile: () => wasmUrl, print: () => {}, printErr: () => {} });
      const method =
        ext === 'brep'
          ? 'ReadBrepFile'
          : ['iges', 'igs'].includes(ext)
            ? 'ReadIgesFile'
            : 'ReadStepFile';
      const result = occt[method](file.data, {
        linearUnit: 'millimeter',
        linearDeflectionType: 'bounding_box_ratio',
        linearDeflection: 0.002,
        angularDeflection: 0.5,
      });
      if (!result.success)
        throw new Error('This CAD file could not be converted into a 3D preview.');
      meshes = result.meshes.map((mesh) => ({
        positions: mesh.attributes.position.array,
        normals: mesh.attributes.normal?.array,
        indices: mesh.index?.array,
        color: mesh.color,
      }));
    } else {
      const geometryData = (g) => ({
        positions: g.attributes.position?.array,
        normals: g.attributes.normal?.array,
        indices: g.index?.array,
      });
      if (ext === 'stl') {
        const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
        meshes = [
          geometryData(
            new STLLoader().parse(
              file.data.buffer.slice(
                file.data.byteOffset,
                file.data.byteOffset + file.data.byteLength,
              ),
            ),
          ),
        ];
      } else if (ext === 'obj') {
        const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
        const object = new OBJLoader().parse(new TextDecoder().decode(file.data));
        object.traverse((node) => {
          if (node.isMesh) meshes.push(geometryData(node.geometry));
        });
      } else throw new Error('No 3D preview for this file format.');
    }
    let vertices = 0;
    meshes = meshes
      .filter((m) => m.positions?.length)
      .map((m) => {
        vertices += m.positions.length / 3;
        if (vertices > 2000000)
          throw new Error('This model exceeds the preview limit of 2 million vertices.');
        if (
          m.positions.length % 3 ||
          m.positions.some((n) => !Number.isFinite(n) || Math.abs(n) > 1e12)
        )
          throw new Error('The model contains invalid vertices.');
        if (m.indices?.some((i) => !Number.isInteger(i) || i < 0 || i >= m.positions.length / 3))
          throw new Error('The model contains invalid faces.');
        return {
          positions: new Float32Array(m.positions),
          normals: m.normals?.length === m.positions.length ? new Float32Array(m.normals) : null,
          indices: m.indices?.length ? new Uint32Array(m.indices) : null,
          color: m.color,
        };
      });
    if (!meshes.length) throw new Error('No triangle surfaces found in the model.');
    self.postMessage(
      { result: { meshes } },
      meshes.flatMap((m) => [
        m.positions.buffer,
        ...(m.normals ? [m.normals.buffer] : []),
        ...(m.indices ? [m.indices.buffer] : []),
      ]),
    );
  } catch (e) {
    self.postMessage({ error: e.message || 'Unable to preview this file.' });
  }
};
