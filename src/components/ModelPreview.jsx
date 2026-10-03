import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { convertPreview } from '../lib/preview/convert';
import { Busy, Notice } from './common';

export default function ModelPreview({ file }) {
  const host = useRef(),
    reset = useRef(() => {}),
    [status, setStatus] = useState('Loading 3D model…'),
    [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let renderer,
      controls,
      observer,
      group,
      renderScene,
      disposed = false;
    const updateAppearance = () => {
      if (!renderer || !host.current || disposed) return;
      renderer.setClearColor(
        getComputedStyle(host.current).getPropertyValue('--model-background').trim() || '#edf2ef',
      );
      renderScene?.();
    };
    window.addEventListener('icit2-theme-change', updateAppearance);
    setStatus('Loading 3D model…');
    setError('');
    const disposeModel = () =>
      group?.traverse((n) => {
        n.geometry?.dispose();
        n.material?.dispose();
      });
    convertPreview(file, {}, controller.signal)
      .then(({ meshes }) => {
        if (disposed) return;
        try {
          renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
        } catch {
          throw new Error(
            '3D preview is unavailable because WebGL could not start. You can still download the model.',
          );
        }
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        updateAppearance();
        renderer.domElement.setAttribute('aria-label', `3D preview of ${file.name}`);
        renderer.domElement.setAttribute('role', 'img');
        renderer.domElement.tabIndex = 0;
        host.current.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        group = new THREE.Group();
        for (const mesh of meshes) {
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
          if (mesh.normals)
            geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
          if (mesh.indices) geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
          if (!mesh.normals) geometry.computeVertexNormals();
          const material = new THREE.MeshStandardMaterial({
            color: mesh.color ? new THREE.Color(...mesh.color) : '#628b7d',
            roughness: 0.65,
            metalness: 0.15,
            side: THREE.DoubleSide,
          });
          group.add(new THREE.Mesh(geometry, material));
        }
        const box = new THREE.Box3().setFromObject(group),
          center = box.getCenter(new THREE.Vector3()),
          size = box.getSize(new THREE.Vector3()),
          span = Math.max(size.x, size.y, size.z);
        if (!Number.isFinite(span) || span <= 0)
          throw new Error('This model has no visible extent.');
        group.position.copy(center.multiplyScalar(-1));
        const normalized = new THREE.Group();
        normalized.scale.setScalar(2 / span);
        normalized.add(group);
        scene.add(normalized);
        const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
        scene.add(new THREE.HemisphereLight('#ffffff', '#68786f', 3));
        const light = new THREE.DirectionalLight('#ffffff', 3);
        light.position.set(4, 6, 5);
        scene.add(light);
        controls = new OrbitControls(camera, renderer.domElement);
        controls.minDistance = 0.3;
        controls.maxDistance = 30;
        controls.enableDamping = false;
        const render = () => renderer.render(scene, camera);
        renderScene = render;
        reset.current = () => {
          const vertical = THREE.MathUtils.degToRad(camera.fov / 2);
          const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
          const radius = new THREE.Box3()
            .setFromObject(normalized)
            .getBoundingSphere(new THREE.Sphere()).radius;
          const distance = (radius / Math.sin(Math.min(vertical, horizontal))) * 1.15;
          camera.position.set(1, 0.8, 1).normalize().multiplyScalar(distance);
          controls.target.set(0, 0, 0);
          controls.update();
          render();
        };
        controls.addEventListener('change', render);
        const resize = () => {
          if (disposed) return;
          const { width, height } = host.current.getBoundingClientRect();
          renderer.setSize(Math.max(1, width), Math.max(1, height));
          camera.aspect = Math.max(1, width) / Math.max(1, height);
          camera.updateProjectionMatrix();
          reset.current();
        };
        observer = new ResizeObserver(resize);
        observer.observe(host.current);
        reset.current();
        resize();
        setStatus('');
      })
      .catch((e) => {
        if (!disposed && e.name !== 'AbortError') {
          setError(e.message);
          setStatus('');
          disposeModel();
          controls?.dispose();
          renderer?.dispose();
          renderer?.domElement.remove();
          window.removeEventListener('icit2-theme-change', updateAppearance);
        }
      });
    return () => {
      disposed = true;
      window.removeEventListener('icit2-theme-change', updateAppearance);
      controller.abort();
      observer?.disconnect();
      controls?.dispose();
      disposeModel();
      renderer?.dispose();
      renderer?.forceContextLoss();
      renderer?.domElement.remove();
      reset.current = () => {};
    };
  }, [file.id]);
  return (
    <>
      {status && <Busy>{status}</Busy>}
      <Notice error>{error}</Notice>
      <div className="model-stage" ref={host} hidden={!!error} />
      {!error && (
        <div className="preview-tools">
          <span className="small muted">
            Drag to rotate · scroll or pinch to zoom · right-drag to pan
          </span>
          <button
            type="button"
            className="text-button"
            disabled={!!status}
            onClick={() => reset.current()}
          >
            Reset 3D view
          </button>
        </div>
      )}
    </>
  );
}
