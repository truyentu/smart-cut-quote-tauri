import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  Chip,
  CircularProgress,
  IconButton,
  Stack,
  Switch,
  Tooltip,
  Typography,
} from '@mui/material';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import ViewInArIcon from '@mui/icons-material/ViewInAr';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getAppPlatform } from '../../platform';
import {
  applyStepPbrMaterialsToObject3D,
  fitIsometricCameraToObject,
  inspectGlbBinaryMaterials,
  updateStepPbrHighlightMode,
  type GlbMaterialBreakdown,
  type StepPbrMaterialHandles,
} from './glbSceneBuilder';

interface StepThreeGlbViewerProps {
  glbPath?: string;
  isometricThumbDataUrl?: string;
  bbox3DMm?: { x: number; y: number; z: number };
  partName: string;
  isVi: boolean;
}

let cachedWebGlSupport: boolean | null = null;

function probeWebGlSupportedOnce(): boolean {
  if (cachedWebGlSupport !== null) {
    return cachedWebGlSupport;
  }
  if (typeof document === 'undefined') {
    cachedWebGlSupport = false;
    return false;
  }
  const probeCanvas = document.createElement('canvas');
  try {
    const gl =
      (probeCanvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (probeCanvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) {
      cachedWebGlSupport = false;
      return false;
    }
    // Immediately release the temporary probe context so we NEVER leak towards Chromium's 16-context limit!
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // Ignore extension errors
    }
    cachedWebGlSupport = true;
    return true;
  } catch {
    cachedWebGlSupport = false;
    return false;
  }
}

export default function StepThreeGlbViewer({
  glbPath,
  isometricThumbDataUrl,
  bbox3DMm,
  partName,
  isVi,
}: StepThreeGlbViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const resetCameraFnRef = useRef<(() => void) | null>(null);
  const highlightRef = useRef<boolean>(true);
  const pbrHandlesRef = useRef<StepPbrMaterialHandles | null>(null);
  const stageRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    activeGroup: THREE.Object3D | null;
    meshDisposables: Array<{ dispose: () => void }>;
  } | null>(null);

  const [loading, setLoading] = useState<boolean>(false);
  const [highlightFeatures, setHighlightFeatures] = useState<boolean>(true);
  const [webglFallback, setWebglFallback] = useState<boolean>(false);
  const [glbSummary, setGlbSummary] = useState<GlbMaterialBreakdown | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  highlightRef.current = highlightFeatures;

  const handleResetView = useCallback(() => {
    resetCameraFnRef.current?.();
  }, []);

  const clearActiveMeshFromStage = useCallback(() => {
    const st = stageRef.current;
    pbrHandlesRef.current = null;
    resetCameraFnRef.current = null;
    if (!st) return;
    if (st.activeGroup) {
      st.scene.remove(st.activeGroup);
      st.activeGroup = null;
    }
    for (const d of st.meshDisposables) {
      try {
        d.dispose();
      } catch {
        // Ignore GPU disposal errors
      }
    }
    st.meshDisposables = [];
  }, []);

  // 1. Persistent WebGLRenderer + OrbitControls lifecycle (1 WebGL context for the entire viewer lifetime)
  useEffect(() => {
    const host = containerRef.current;
    if (!host || !probeWebGlSupportedOnce()) {
      setWebglFallback(true);
      return () => {};
    }

    let rafId: number | null = null;
    let resizeObs: ResizeObserver | null = null;
    let renderer: THREE.WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let unmounted = false;

    try {
      const scene = new THREE.Scene();

      const width = Math.max(host.clientWidth, 240);
      const height = Math.max(host.clientHeight, 220);

      const camera = new THREE.PerspectiveCamera(38, width / height, 0.5, 50_000);
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
      renderer.setClearColor(0x000000, 0);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      host.innerHTML = '';
      host.appendChild(renderer.domElement);

      const hemiLight = new THREE.HemisphereLight('#ffffff', '#94a3b8', 0.92);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight('#ffffff', 1.15);
      keyLight.position.set(220, -240, 320);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight('#cbd5e1', 0.55);
      rimLight.position.set(-200, 220, -140);
      scene.add(rimLight);

      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;

      stageRef.current = {
        scene,
        camera,
        renderer,
        controls,
        activeGroup: null,
        meshDisposables: [],
      };

      if (typeof ResizeObserver !== 'undefined') {
        resizeObs = new ResizeObserver(() => {
          if (!renderer || !host) return;
          const nw = Math.max(host.clientWidth, 160);
          const nh = Math.max(host.clientHeight, 160);
          camera.aspect = nw / nh;
          camera.updateProjectionMatrix();
          renderer.setSize(nw, nh);
        });
        resizeObs.observe(host);
      }

      const animate = () => {
        if (unmounted || !renderer) return;
        controls?.update();
        renderer.render(scene, camera);
        rafId = window.requestAnimationFrame(animate);
      };
      animate();
    } catch {
      setWebglFallback(true);
    }

    return () => {
      unmounted = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObs?.disconnect();
      clearActiveMeshFromStage();
      controls?.dispose();
      if (renderer) {
        try {
          renderer.forceContextLoss();
        } catch {
          // Ignore forceContextLoss errors in software/mock contexts
        }
        renderer.dispose();
        renderer.domElement.remove();
      }
      stageRef.current = null;
    };
  }, [clearActiveMeshFromStage]);

  // 2. Swap ONLY the 3D GLB mesh when `glbPath` changes (zero new WebGL contexts!)
  useEffect(() => {
    let cancelled = false;
    clearActiveMeshFromStage();

    if (!glbPath) {
      setGlbSummary(null);
      setLoadError(null);
      setLoading(false);
      setWebglFallback(true);
      return () => {};
    }

    const loadMesh = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const rawBytes = await getAppPlatform().files.readBinaryFile(glbPath);
        if (cancelled) return;

        const breakdown = inspectGlbBinaryMaterials(rawBytes);
        setGlbSummary(breakdown);

        const st = stageRef.current;
        if (!st) {
          setWebglFallback(true);
          setLoading(false);
          return;
        }

        const loader = new GLTFLoader();
        const arrayBuffer = rawBytes.slice().buffer;
        const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
          loader.parse(
            arrayBuffer,
            '',
            (parsed) => resolve(parsed as { scene: THREE.Group }),
            (err) => reject(err),
          );
        });

        if (cancelled || stageRef.current !== st) {
          gltf.scene.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (m.isMesh) {
              m.geometry?.dispose?.();
              const mats = Array.isArray(m.material) ? m.material : [m.material];
              mats.forEach((mat) => mat?.dispose?.());
            }
          });
          return;
        }

        clearActiveMeshFromStage();
        const styled = applyStepPbrMaterialsToObject3D(gltf.scene, highlightRef.current);
        st.meshDisposables = styled.disposables;
        st.activeGroup = gltf.scene;
        pbrHandlesRef.current = styled.materials;
        st.scene.add(gltf.scene);

        const target = new THREE.Vector3();
        fitIsometricCameraToObject(st.camera, gltf.scene, target);
        st.controls.target.copy(target);
        st.controls.update();

        resetCameraFnRef.current = () => {
          const cur = stageRef.current;
          if (!cur || !cur.activeGroup) return;
          const nextTarget = new THREE.Vector3();
          fitIsometricCameraToObject(cur.camera, cur.activeGroup, nextTarget);
          cur.controls.target.copy(nextTarget);
          cur.controls.update();
        };

        setWebglFallback(false);
        setLoading(false);
        window.requestAnimationFrame(() => {
          const cur = stageRef.current;
          const hostEl = containerRef.current;
          if (!cur || !hostEl) return;
          const nw = Math.max(hostEl.clientWidth, 160);
          const nh = Math.max(hostEl.clientHeight, 160);
          cur.camera.aspect = nw / nh;
          cur.camera.updateProjectionMatrix();
          cur.renderer.setSize(nw, nh);
        });
      } catch (err) {
        if (cancelled) return;
        setWebglFallback(true);
        setLoadError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      }
    };

    void loadMesh();
    return () => {
      cancelled = true;
    };
  }, [glbPath, clearActiveMeshFromStage]);

  // 3. Toggle PBR Bend/Forming/Auto-Rip highlight colors IN-PLACE (preserves rotated camera angle!)
  useEffect(() => {
    if (pbrHandlesRef.current) {
      updateStepPbrHighlightMode(pbrHandlesRef.current, highlightFeatures);
    }
  }, [highlightFeatures]);

  const fmtDim = (v: number) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));

  return (
    <Box
      data-testid="step-3d-glb-viewer"
      sx={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: 240,
        minWidth: 0,
        bgcolor: '#f8fafc',
        background: 'linear-gradient(180deg, #f8fafc 0%, #e9eff6 100%)',
        borderRadius: 2,
        overflow: 'hidden',
        border: '1px solid #cbd5e1',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top Overlay Toolbar */}
      <Box
        sx={{
          position: 'absolute',
          top: 8,
          left: 8,
          right: 8,
          zIndex: 3,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 0.75,
          flexWrap: 'wrap',
          pointerEvents: 'none',
        }}
      >
        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ pointerEvents: 'auto', minWidth: 0 }}>
          <Chip
            size="small"
            icon={<ViewInArIcon sx={{ fontSize: 15, color: '#0284c7 !important' }} />}
            label={isVi ? '3D Mô hình Gấp' : '3D Folded'}
            sx={{
              bgcolor: 'rgba(255, 255, 255, 0.92)',
              backdropFilter: 'blur(6px)',
              color: '#0f172a',
              border: '1px solid #cbd5e1',
              boxShadow: '0 1px 2px rgba(15, 23, 42, 0.06)',
              fontWeight: 700,
              fontSize: '0.72rem',
            }}
          />
          {bbox3DMm && (
            <Chip
              size="small"
              label={`${fmtDim(bbox3DMm.x)}×${fmtDim(bbox3DMm.y)}×${fmtDim(bbox3DMm.z)} mm`}
              sx={{
                bgcolor: 'rgba(255, 255, 255, 0.88)',
                backdropFilter: 'blur(6px)',
                color: '#334155',
                border: '1px solid #cbd5e1',
                fontWeight: 600,
                fontSize: '0.7rem',
              }}
            />
          )}
        </Stack>

        <Stack direction="row" spacing={0.5} alignItems="center" sx={{ pointerEvents: 'auto' }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              bgcolor: 'rgba(255, 255, 255, 0.92)',
              backdropFilter: 'blur(6px)',
              border: '1px solid #cbd5e1',
              boxShadow: '0 1px 2px rgba(15, 23, 42, 0.05)',
              borderRadius: 1.5,
              px: 0.75,
              py: 0.1,
            }}
          >
            <Typography variant="caption" sx={{ color: '#334155', fontWeight: 600, fontSize: '0.68rem', mr: 0.25 }}>
              {isVi ? 'Tô vùng chấn' : 'Highlight'}
            </Typography>
            <Switch
              size="small"
              checked={highlightFeatures}
              onChange={(e) => setHighlightFeatures(e.target.checked)}
              inputProps={{ 'aria-label': isVi ? 'Tô nổi vùng chấn và mối hàn' : 'Highlight bends and seams' }}
            />
          </Box>
          {!webglFallback && (
            <Tooltip title={isVi ? 'Đặt lại góc nhìn Isometric' : 'Reset Isometric View'}>
              <IconButton
                size="small"
                onClick={handleResetView}
                data-testid="step-3d-reset-camera-btn"
                sx={{
                  bgcolor: 'rgba(255, 255, 255, 0.92)',
                  backdropFilter: 'blur(6px)',
                  color: '#334155',
                  border: '1px solid #cbd5e1',
                  boxShadow: '0 1px 2px rgba(15, 23, 42, 0.05)',
                  '&:hover': { bgcolor: '#f1f5f9', color: '#0f172a' },
                }}
              >
                <RestartAltIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </Stack>
      </Box>

      {/* Main 3D Canvas / Isometric Fallback */}
      <Box
        ref={containerRef}
        sx={{
          flex: 1,
          width: '100%',
          minHeight: 220,
          display: webglFallback ? 'none' : 'block',
          cursor: 'grab',
          '&:active': { cursor: 'grabbing' },
        }}
      />

      {webglFallback && (
        <Box
          data-testid="step-3d-svg-fallback"
          sx={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            p: 2,
            gap: 1,
          }}
        >
          {isometricThumbDataUrl ? (
            <Box
              component="img"
              src={isometricThumbDataUrl}
              alt={partName}
              sx={{
                maxWidth: '82%',
                maxHeight: 210,
                objectFit: 'contain',
                borderRadius: 2,
                bgcolor: '#ffffff',
                border: '1px solid #cbd5e1',
                boxShadow: '0 4px 14px rgba(15, 23, 42, 0.08)',
              }}
            />
          ) : (
            <Typography variant="body2" sx={{ color: '#64748b', textAlign: 'center' }}>
              {loadError || (isVi ? 'Xem trước hình chiếu 3D' : '3D Preview')}
            </Typography>
          )}
        </Box>
      )}

      {loading && (
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            bgcolor: 'rgba(248, 250, 252, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 4,
          }}
        >
          <CircularProgress size={28} sx={{ color: '#0284c7' }} />
        </Box>
      )}

      {/* Bottom Color Legend */}
      <Box
        data-testid="step-3d-material-legend"
        sx={{
          position: 'absolute',
          bottom: 8,
          left: 8,
          right: 8,
          zIndex: 3,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 0.75,
          bgcolor: 'rgba(255, 255, 255, 0.9)',
          backdropFilter: 'blur(6px)',
          border: '1px solid #e2e8f0',
          borderRadius: 1.5,
          px: 1,
          py: 0.35,
          pointerEvents: 'none',
        }}
      >
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: '#aebbd0', border: '1px solid #475569' }} />
            <Typography variant="caption" sx={{ color: '#334155', fontWeight: 600, fontSize: '0.68rem' }}>
              {isVi ? 'Mặt tấm phẳng' : 'Flat Sheet'}
            </Typography>
          </Stack>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: '#f59e0b', border: '1px solid #b45309' }} />
            <Typography variant="caption" sx={{ color: '#b45309', fontWeight: 600, fontSize: '0.68rem' }}>
              {isVi ? 'Vùng chấn' : 'Bend Zone'}
            </Typography>
          </Stack>
          {(glbSummary?.hasAutoRipSeam || false) && (
            <Stack direction="row" spacing={0.5} alignItems="center">
              <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: '#f43f5e', border: '1px solid #be123c' }} />
              <Typography variant="caption" sx={{ color: '#be123c', fontSize: '0.68rem', fontWeight: 700 }}>
                {isVi ? 'Khe hàn tự xẻ' : 'Auto-Rip Seam'}
              </Typography>
            </Stack>
          )}
          {(glbSummary?.hasFormingZone || false) && (
            <Stack direction="row" spacing={0.5} alignItems="center">
              <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: '#3b82f6', border: '1px solid #1d4ed8' }} />
              <Typography variant="caption" sx={{ color: '#1d4ed8', fontWeight: 600, fontSize: '0.68rem' }}>
                {isVi ? 'Gân dập' : 'Forming'}
              </Typography>
            </Stack>
          )}
        </Stack>
        <Typography variant="caption" sx={{ color: '#64748b', fontSize: '0.66rem', fontWeight: 500 }}>
          {isVi ? 'Kéo chuột xoay • Lăn chuột zoom' : 'Drag to rotate • Scroll to zoom'}
        </Typography>
      </Box>
    </Box>
  );
}
