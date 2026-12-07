import * as THREE from 'three';

export interface GlbMaterialBreakdown {
  validGlb: boolean;
  totalPrimitives: number;
  totalTriangles: number;
  hasBaseSheet: boolean;
  hasBendZone: boolean;
  hasFormingZone: boolean;
  hasAutoRipSeam: boolean;
  materialNames: string[];
}

const GLB_MAGIC = 0x46546c67; // "glTF"
const GLB_JSON_CHUNK_TYPE = 0x4e4f534a; // "JSON"

/**
 * Deterministically inspects binary glTF 2.0 (`.glb`) bytes emitted by Stage 9 of `SHSP`
 * to extract PBR material categories (`BASE_SHEET`/`FLAT_FACE`, `BEND_ZONE`, `FORMING_ZONE`, `AUTO_RIP_SEAM`)
 * and triangle counts — works identically in Browser and Node/JSDOM without requiring WebGL.
 */
export function inspectGlbBinaryMaterials(glbBytes: Uint8Array): GlbMaterialBreakdown {
  const empty: GlbMaterialBreakdown = {
    validGlb: false,
    totalPrimitives: 0,
    totalTriangles: 0,
    hasBaseSheet: false,
    hasBendZone: false,
    hasFormingZone: false,
    hasAutoRipSeam: false,
    materialNames: [],
  };

  if (!glbBytes || glbBytes.byteLength < 20) {
    return empty;
  }

  const view = new DataView(glbBytes.buffer, glbBytes.byteOffset, glbBytes.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  if (magic !== GLB_MAGIC || version !== 2) {
    return empty;
  }

  const jsonChunkLen = view.getUint32(12, true);
  const jsonChunkType = view.getUint32(16, true);
  if (jsonChunkType !== GLB_JSON_CHUNK_TYPE || 20 + jsonChunkLen > glbBytes.byteLength) {
    return empty;
  }

  try {
    const jsonText = new TextDecoder('utf-8').decode(glbBytes.subarray(20, 20 + jsonChunkLen));
    const gltf = JSON.parse(jsonText) as {
      materials?: Array<{ name?: string }>;
      accessors?: Array<{ count?: number }>;
      meshes?: Array<{
        primitives?: Array<{
          indices?: number;
          material?: number;
          attributes?: { POSITION?: number };
        }>;
      }>;
    };

    const materialNames = (gltf.materials || [])
      .map((m) => (typeof m?.name === 'string' ? m.name.trim() : ''))
      .filter(Boolean);
    const upperSet = new Set(materialNames.map((n) => n.toUpperCase()));

    let totalPrimitives = 0;
    let totalTriangles = 0;
    for (const mesh of gltf.meshes || []) {
      for (const prim of mesh.primitives || []) {
        totalPrimitives++;
        if (typeof prim.indices === 'number' && gltf.accessors?.[prim.indices]?.count) {
          totalTriangles += Math.floor((gltf.accessors[prim.indices].count || 0) / 3);
        } else if (
          typeof prim.attributes?.POSITION === 'number' &&
          gltf.accessors?.[prim.attributes.POSITION]?.count
        ) {
          totalTriangles += Math.floor((gltf.accessors[prim.attributes.POSITION].count || 0) / 3);
        }
      }
    }

    return {
      validGlb: true,
      totalPrimitives,
      totalTriangles,
      hasBaseSheet: upperSet.has('BASE_SHEET') || upperSet.has('FLAT_FACE'),
      hasBendZone: upperSet.has('BEND_ZONE'),
      hasFormingZone: upperSet.has('FORMING_ZONE'),
      hasAutoRipSeam: upperSet.has('AUTO_RIP_SEAM'),
      materialNames,
    };
  } catch {
    return empty;
  }
}

export function classifyGlbMaterialCategory(
  rawName: string | undefined,
): 'base' | 'bend' | 'forming' | 'rip' {
  const upper = (rawName || '').trim().toUpperCase();
  if (upper === 'AUTO_RIP_SEAM' || upper.includes('RIP')) return 'rip';
  if (upper === 'BEND_ZONE' || upper.includes('BEND')) return 'bend';
  if (upper === 'FORMING_ZONE' || upper.includes('FORM')) return 'forming';
  return 'base';
}

export interface StepPbrMaterialHandles {
  baseMat: THREE.MeshStandardMaterial;
  bendMat: THREE.MeshStandardMaterial;
  formingMat: THREE.MeshStandardMaterial;
  ripMat: THREE.MeshStandardMaterial;
}

export function updateStepPbrHighlightMode(
  handles: StepPbrMaterialHandles,
  highlightFeatures: boolean,
): void {
  handles.bendMat.color.set(highlightFeatures ? '#f59e0b' : '#aebbd0');
  handles.bendMat.emissive.set(highlightFeatures ? '#d97706' : '#000000');
  handles.bendMat.emissiveIntensity = highlightFeatures ? 0.24 : 0;
  handles.bendMat.needsUpdate = true;

  handles.formingMat.color.set(highlightFeatures ? '#3b82f6' : '#aebbd0');
  handles.formingMat.emissive.set(highlightFeatures ? '#1d4ed8' : '#000000');
  handles.formingMat.emissiveIntensity = highlightFeatures ? 0.2 : 0;
  handles.formingMat.needsUpdate = true;

  handles.ripMat.color.set(highlightFeatures ? '#f43f5e' : '#ef4444');
  handles.ripMat.emissive.set('#e11d48');
  handles.ripMat.emissiveIntensity = highlightFeatures ? 0.38 : 0.15;
  handles.ripMat.needsUpdate = true;
}

/**
 * Enhances a loaded Three.js glTF scene with crisp industrial CAD PBR materials
 * and 18-degree feature crease lines (`EdgesGeometry`), returning all GPU disposables
 * and live material handles so highlight mode can be toggled in-place without reloading.
 */
export function applyStepPbrMaterialsToObject3D(
  root: THREE.Object3D,
  highlightFeatures: boolean,
): {
  disposables: Array<{ dispose: () => void }>;
  materials: StepPbrMaterialHandles;
} {
  const disposables: Array<{ dispose: () => void }> = [];

  const baseMat = new THREE.MeshStandardMaterial({
    name: 'SC_FLAT_FACE',
    color: new THREE.Color('#aebbd0'),
    metalness: 0.28,
    roughness: 0.44,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  const bendMat = new THREE.MeshStandardMaterial({
    name: 'SC_BEND_ZONE',
    color: new THREE.Color(highlightFeatures ? '#f59e0b' : '#aebbd0'),
    emissive: new THREE.Color(highlightFeatures ? '#d97706' : '#000000'),
    emissiveIntensity: highlightFeatures ? 0.2 : 0,
    metalness: 0.24,
    roughness: 0.4,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  const formingMat = new THREE.MeshStandardMaterial({
    name: 'SC_FORMING_ZONE',
    color: new THREE.Color(highlightFeatures ? '#3b82f6' : '#aebbd0'),
    emissive: new THREE.Color(highlightFeatures ? '#1d4ed8' : '#000000'),
    emissiveIntensity: highlightFeatures ? 0.18 : 0,
    metalness: 0.26,
    roughness: 0.42,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  const ripMat = new THREE.MeshStandardMaterial({
    name: 'SC_AUTO_RIP_SEAM',
    color: new THREE.Color(highlightFeatures ? '#f43f5e' : '#ef4444'),
    emissive: new THREE.Color('#e11d48'),
    emissiveIntensity: highlightFeatures ? 0.32 : 0.15,
    metalness: 0.18,
    roughness: 0.36,
    side: THREE.DoubleSide,
  });

  const creaseLineMat = new THREE.LineBasicMaterial({
    color: new THREE.Color('#334155'),
    transparent: true,
    opacity: 0.72,
  });

  disposables.push(baseMat, bendMat, formingMat, ripMat, creaseLineMat);

  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      meshes.push(obj as THREE.Mesh);
    }
  });

  for (const mesh of meshes) {
    const origMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const category = classifyGlbMaterialCategory(origMat?.name);
    if (origMat && typeof origMat.dispose === 'function') {
      disposables.push(origMat);
    }
    if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
      disposables.push(mesh.geometry);
    }

    if (category === 'rip') {
      mesh.material = ripMat;
    } else if (category === 'bend') {
      mesh.material = bendMat;
    } else if (category === 'forming') {
      mesh.material = formingMat;
    } else {
      mesh.material = baseMat;
    }

    if (category !== 'rip' && mesh.geometry) {
      const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, 18);
      disposables.push(edgesGeo);
      const lineSegs = new THREE.LineSegments(edgesGeo, creaseLineMat);
      lineSegs.renderOrder = 2;
      mesh.add(lineSegs);
    }
  }

  return {
    disposables,
    materials: { baseMat, bendMat, formingMat, ripMat },
  };
}

export function fitIsometricCameraToObject(
  camera: THREE.PerspectiveCamera,
  object: THREE.Object3D,
  targetOut: THREE.Vector3,
): { radius: number } {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) {
    targetOut.set(0, 0, 0);
    camera.position.set(150, -150, 120);
    camera.up.set(0, 0, 1);
    camera.lookAt(targetOut);
    return { radius: 100 };
  }

  box.getCenter(targetOut);
  const sphere = new THREE.Sphere();
  box.getBoundingSphere(sphere);
  const radius = Math.max(sphere.radius, 5);

  const fovRad = (camera.fov * Math.PI) / 180;
  const dist = (radius / Math.sin(fovRad / 2)) * 1.18;

  // CAD Z-up isometric viewing direction
  const isoDir = new THREE.Vector3(1, -1, 0.78).normalize();
  camera.up.set(0, 0, 1);
  camera.near = Math.max(0.1, dist * 0.01);
  camera.far = Math.max(5000, dist * 20);
  camera.position.copy(targetOut).addScaledVector(isoDir, dist);
  camera.lookAt(targetOut);
  camera.updateProjectionMatrix();

  return { radius };
}
