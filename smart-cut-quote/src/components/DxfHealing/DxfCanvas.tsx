/**
 * DXF Canvas Component
 * Three.js canvas for rendering and editing DXF entities
 */

import { useRef, useEffect, useState, useMemo } from 'react';
import { Box } from '@mui/material';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { useDxfHealingStore } from '../../stores/dxfHealingStore';
import {
  updateSceneWithEntities,
  fitCameraToEntities,
  findEntityAtPoint,
  screenToWorld,
  clearSnapIndicators,
  createSnapIndicator,
  findNearestEndpoint,
  highlightEndpoint,
  clearEndpointHighlights,
  findEntitiesInBox,
} from '../../services/threeRenderService';

export default function DxfCanvas() {
  const canvasRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const animationIdRef = useRef<number | null>(null);

  // State for merge mode
  const [firstEndpoint, setFirstEndpoint] = useState<{
    entityId: string;
    vertexIndex: number;
  } | null>(null);

  // State for drag-to-select (visual feedback)
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragEnd, setDragEnd] = useState<{ x: number; y: number } | null>(null);

  // Refs for pan functionality
  const isPanningRef = useRef(false);
  const lastPanPos = useRef<{ x: number; y: number } | null>(null);

  // Get entities and selection from store
  const entities = useDxfHealingStore(state => state.entities);
  const selectedEntityIds = useDxfHealingStore(state => state.selectedEntityIds);
  const selectEntity = useDxfHealingStore(state => state.selectEntity);
  const selectMultiple = useDxfHealingStore(state => state.selectMultiple);
  const mergeEndpoints = useDxfHealingStore(state => state.mergeEndpoints);
  const activeTool = useDxfHealingStore(state => state.activeTool);
  const settings = useDxfHealingStore(state => state.settings);

  // Get visible layers as a STABLE string key (prevents infinite re-renders)
  const visibleLayersKey = useDxfHealingStore(
    state => [...state.visibleLayers].sort().join(',')
  );

  // Reconstruct Set from key when needed
  const visibleLayersSet = useMemo(
    () => new Set(visibleLayersKey.split(',').filter(Boolean)),
    [visibleLayersKey]
  );

  // React event handlers for mouse interactions
  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    console.log(`🖱️ React Mouse DOWN - button=${e.button}`);

    // Button 0 = LEFT (select), Button 2 = RIGHT (pan)
    if (e.button === 0) {
      // LEFT CLICK: Start drag-to-select
      e.preventDefault();
      e.stopPropagation();

      const pos = { x: e.clientX, y: e.clientY };

      // Make sure panning is off
      isPanningRef.current = false;

      setIsDragging(true);
      setDragStart(pos);
      setDragEnd(pos);

      console.log('🎯 Started drag-to-select at', e.clientX, e.clientY);
    } else if (e.button === 2) {
      // RIGHT CLICK: Start pan
      e.preventDefault();

      // Make sure selection is off
      setIsDragging(false);
      setDragStart(null);
      setDragEnd(null);

      isPanningRef.current = true;
      lastPanPos.current = { x: e.clientX, y: e.clientY };

      if (canvasRef.current) {
        canvasRef.current.style.cursor = 'grabbing';
      }

      console.log('✋ Started panning at', e.clientX, e.clientY);
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    // Handle drag-to-select
    if (isDragging && dragStart) {
      setDragEnd({ x: e.clientX, y: e.clientY });
    }

    // Handle pan
    if (isPanningRef.current && lastPanPos.current && cameraRef.current && rendererRef.current && sceneRef.current) {
      const deltaX = e.clientX - lastPanPos.current.x;
      const deltaY = e.clientY - lastPanPos.current.y;

      const camera = cameraRef.current;
      const width = canvasRef.current?.clientWidth || 1;
      const height = canvasRef.current?.clientHeight || 1;

      // Convert screen delta to world delta
      // For OrthographicCamera, pan by moving camera position in X and Y
      const worldDeltaX = -deltaX * (camera.right - camera.left) / width;
      const worldDeltaY = deltaY * (camera.top - camera.bottom) / height;

      // Move camera position (not frustum!)
      camera.position.x += worldDeltaX;
      camera.position.y += worldDeltaY;

      // Update camera matrices after position change
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();

      // Force immediate render
      rendererRef.current.render(sceneRef.current, camera);

      lastPanPos.current = { x: e.clientX, y: e.clientY };

      console.log(`🔄 Panning: delta=(${deltaX}, ${deltaY}) camera pos=(${camera.position.x.toFixed(2)}, ${camera.position.y.toFixed(2)})`);
    }
  };

  const handleCanvasMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    console.log(`🖱️ React Mouse UP - button=${e.button}`);

    if (e.button === 0 && isDragging && dragStart && dragEnd && cameraRef.current && rendererRef.current) {
      // LEFT CLICK: Check if it's a click (no drag) or drag-to-select
      e.preventDefault();
      e.stopPropagation();

      const camera = cameraRef.current;
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;

      // Calculate distance moved
      const dragDistance = Math.sqrt(
        Math.pow(dragEnd.x - dragStart.x, 2) +
        Math.pow(dragEnd.y - dragStart.y, 2)
      );

      // If drag distance < 5 pixels, treat as click (single entity selection)
      if (dragDistance < 5 && sceneRef.current) {
        // CLICK: Select single entity at point using Raycaster
        const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

        console.log(`🎯 Click at screen=(${e.clientX}, ${e.clientY}) NDC=(${x.toFixed(2)}, ${y.toFixed(2)})`);

        // Use Raycaster to find entity at click point
        const raycaster = new THREE.Raycaster();
        raycaster.params.Line = { threshold: 5 }; // Increase line click tolerance to 5 pixels
        const mouse = new THREE.Vector2(x, y);
        raycaster.setFromCamera(mouse, camera);

        // Find intersections with entity meshes
        const entityGroups = sceneRef.current.children.filter(child => child.userData.entityId);
        const intersects = raycaster.intersectObjects(entityGroups, true);

        console.log(`🔍 Raycaster found ${intersects.length} intersections`);

        if (intersects.length > 0) {
          // Find parent group with entityId
          let object = intersects[0].object;
          while (object && !object.userData.entityId) {
            object = object.parent as THREE.Object3D;
          }

          if (object && object.userData.entityId) {
            const entityId = object.userData.entityId as string;
            console.log(`✅ Clicked entity: ${entityId}`);
            selectEntity(entityId);
          } else {
            console.log(`❌ No entity at click point`);
            selectMultiple([]);
          }
        } else {
          console.log(`❌ No entity at click point`);
          // Deselect all by selecting empty
          selectMultiple([]);
        }
      } else {
        // DRAG: Select multiple entities in box
        const x1 = ((dragStart.x - rect.left) / rect.width) * 2 - 1;
        const y1 = -((dragStart.y - rect.top) / rect.height) * 2 + 1;
        const x2 = ((dragEnd.x - rect.left) / rect.width) * 2 - 1;
        const y2 = -((dragEnd.y - rect.top) / rect.height) * 2 + 1;

        // Convert NDC to world coordinates
        const worldStart = {
          x: (x1 * (camera.right - camera.left) / 2) + (camera.left + camera.right) / 2 + camera.position.x,
          y: (y1 * (camera.top - camera.bottom) / 2) + (camera.top + camera.bottom) / 2 + camera.position.y
        };
        const worldEnd = {
          x: (x2 * (camera.right - camera.left) / 2) + (camera.left + camera.right) / 2 + camera.position.x,
          y: (y2 * (camera.top - camera.bottom) / 2) + (camera.top + camera.bottom) / 2 + camera.position.y
        };

        // Find entities in selection box
        const minX = Math.min(worldStart.x, worldEnd.x);
        const maxX = Math.max(worldStart.x, worldEnd.x);
        const minY = Math.min(worldStart.y, worldEnd.y);
        const maxY = Math.max(worldStart.y, worldEnd.y);

        const selectedIds = findEntitiesInBox(
          { minX, maxX, minY, maxY },
          entities
        );

        console.log(`📦 Selected ${selectedIds.length} entities in box:`, {
          screen: { x1: dragStart.x, y1: dragStart.y, x2: dragEnd.x, y2: dragEnd.y },
          world: { minX, maxX, minY, maxY },
          selectedIds
        });

        // Update store with selected entities
        if (selectedIds.length > 0) {
          selectMultiple(selectedIds);
        } else {
          // Deselect all
          selectMultiple([]);
        }
      }

      // Reset drag state
      setIsDragging(false);
      setDragStart(null);
      setDragEnd(null);
    } else if (e.button === 2) {
      // RIGHT CLICK: Complete pan
      isPanningRef.current = false;
      lastPanPos.current = null;

      if (canvasRef.current) {
        canvasRef.current.style.cursor = 'default';
      }

      console.log('✋ Finished panning');
    }
  };

  const handleCanvasMouseLeave = () => {
    // Cancel any ongoing interaction when mouse leaves canvas
    if (isDragging) {
      setIsDragging(false);
      setDragStart(null);
      setDragEnd(null);
    }

    if (isPanningRef.current) {
      isPanningRef.current = false;
      lastPanPos.current = null;

      if (canvasRef.current) {
        canvasRef.current.style.cursor = 'default';
      }
    }
  };

  const handleCanvasContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
  };

  // Initialize Three.js scene
  useEffect(() => {
    if (!canvasRef.current) return;

    // Create scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf5f5f5); // Light gray background
    sceneRef.current = scene;

    // Create orthographic camera (2D view)
    // CRITICAL: For OrthographicCamera, near/far are RELATIVE to camera position!
    // Camera at Z=500, entities at Z=0.15
    // Near/far must include Z=0.15 when camera is at Z=500:
    //   - Near = 0.1 (camera can see from Z=500-0.1=499.9 downwards)
    //   - Far = 1000 (camera can see up to Z=500-1000=-500, includes Z=0.15)
    const aspect = canvasRef.current.clientWidth / canvasRef.current.clientHeight;
    const frustumSize = 1000; // 1000mm visible area initially

    const camera = new THREE.OrthographicCamera(
      (-frustumSize * aspect) / 2, // left
      (frustumSize * aspect) / 2,  // right
      frustumSize / 2,              // top
      -frustumSize / 2,             // bottom
      0.1,                          // near - small positive value
      1000                          // far - large enough to see Z=0.15 from Z=500
    );
    camera.position.z = 500; // Camera at Z=500 looking down at Z=0.15
    camera.lookAt(0, 0, 0);  // Ensure camera looks at origin
    camera.updateProjectionMatrix(); // Apply changes
    cameraRef.current = camera;

    console.log('📷 Camera setup:');
    console.log(`   Position: (${camera.position.x}, ${camera.position.y}, ${camera.position.z})`);
    console.log(`   Near: ${camera.near}, Far: ${camera.far}`);
    console.log(`   Frustum: left=${camera.left}, right=${camera.right}, top=${camera.top}, bottom=${camera.bottom}`);

    // Create renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    const width = canvasRef.current.clientWidth;
    const height = canvasRef.current.clientHeight;

    renderer.setSize(width, height);
    renderer.setPixelRatio(window.devicePixelRatio);
    canvasRef.current.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // NOTE: Mouse event handlers moved to React event handlers (outside useEffect)
    // See handleCanvasMouseDown, handleCanvasMouseMove, handleCanvasMouseUp, etc.

    // Add orbit controls (pan/zoom)
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableRotate = false; // 2D view only

    // CRITICAL FIX: Disable OrbitControls completely for mouse interactions
    // We handle pan/zoom manually to avoid conflicts with our event handlers
    controls.mouseButtons = {
      LEFT: undefined,   // Disable - we handle selection manually
      MIDDLE: undefined, // Disable - we handle pan manually
      RIGHT: undefined,  // Disable - we handle pan manually
    };
    controls.screenSpacePanning = true;
    controls.enabled = false; // DISABLE OrbitControls mouse handling!
    controls.enablePan = false; // Disable pan
    controls.enableZoom = false; // Disable zoom (we use manual wheel handler)
    controls.target.set(0, 0, 0); // Look at origin where entities are
    controls.update(); // Apply target
    controlsRef.current = controls;

    console.log('🎮 OrbitControls configured:');
    console.log(`   enabled=${controls.enabled}, enablePan=${controls.enablePan}, enableZoom=${controls.enableZoom}`);

    console.log('🎮 OrbitControls setup:');
    console.log(`   Target: (${controls.target.x}, ${controls.target.y}, ${controls.target.z})`);

    // REMOVED: Test mouse event listeners were blocking OrbitControls
    // OrbitControls needs to receive wheel events directly for zoom functionality

    // DEBUG: Listen to OrbitControls events to verify it's working
    controls.addEventListener('change', () => {
      console.log(`🔄 OrbitControls changed - Camera frustum: left=${camera.left.toFixed(1)}, right=${camera.right.toFixed(1)}, top=${camera.top.toFixed(1)}, bottom=${camera.bottom.toFixed(1)}`);
    });

    // CRITICAL FIX: OrbitControls doesn't handle OrthographicCamera zoom well with mouse wheel
    // Add manual wheel zoom handler
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();

      const zoomSpeed = 0.1;
      const zoomFactor = event.deltaY > 0 ? (1 + zoomSpeed) : (1 - zoomSpeed);

      // Zoom by scaling frustum
      camera.left *= zoomFactor;
      camera.right *= zoomFactor;
      camera.top *= zoomFactor;
      camera.bottom *= zoomFactor;
      camera.updateProjectionMatrix();

      // CRITICAL: Force immediate render after zoom!
      renderer.render(scene, camera);

      console.log(`🔍 Manual zoom: frustum=${camera.left.toFixed(1)} to ${camera.right.toFixed(1)}`);
    };

    // CRITICAL: Add wheel listener to PARENT container (canvasRef), not renderer.domElement!
    // This ensures wheel events are captured properly
    canvasRef.current.addEventListener('wheel', handleWheel, { passive: false });

    // Mouse handlers already added BEFORE OrbitControls creation (see line 119-120)

    console.log('✅ OrbitControls + manual zoom handler + mouse handlers enabled');

    // Add grid helper
    const gridSize = 2000;
    const gridDivisions = 40;
    const gridHelper = new THREE.GridHelper(gridSize, gridDivisions, 0xcccccc, 0xeeeeee);
    gridHelper.rotation.x = Math.PI / 2; // Flat on XY plane
    scene.add(gridHelper);

    // Add axes helper
    const axesHelper = new THREE.AxesHelper(100);
    scene.add(axesHelper);

    // CRITICAL TEST: Create a simple line from entity coordinates
    console.log('🧪 CRITICAL TEST: Creating line from entity coordinates');
    const simpleTestLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(325, 110, 5),
        new THREE.Vector3(-325, 110, 5)
      ]),
      new THREE.LineBasicMaterial({ color: 0x00ff00, depthTest: false, depthWrite: false })
    );
    simpleTestLine.renderOrder = 3000;
    simpleTestLine.userData = { test: 'green-line' };
    scene.add(simpleTestLine);
    console.log('   GREEN test line added: from (325, 110, 5) to (-325, 110, 5)');
    console.log(`   Scene now has ${scene.children.length} children after green line`);

    // Animation loop
    let frameCount = 0;
    const animate = () => {
      animationIdRef.current = requestAnimationFrame(animate);
      // controls.update(); // Removed - OrbitControls disabled, we handle everything manually
      renderer.render(scene, camera);

      // DISABLE verbose frame logging - it was causing spam
      // Log only once at frameCount=0
      frameCount++;
    };
    animate();

    // Handle window resize
    const handleResize = () => {
      if (!canvasRef.current || !camera || !renderer || !scene) return;

      const width = canvasRef.current.clientWidth;
      const height = canvasRef.current.clientHeight;
      const aspect = width / height;

      const frustum = Math.max(
        camera.right - camera.left,
        camera.top - camera.bottom
      );

      camera.left = (-frustum * aspect) / 2;
      camera.right = (frustum * aspect) / 2;
      camera.top = frustum / 2;
      camera.bottom = -frustum / 2;
      camera.updateProjectionMatrix();

      renderer.setSize(width, height);
    };

    window.addEventListener('resize', handleResize);

    // Cleanup
    return () => {
      window.removeEventListener('resize', handleResize);
      if (canvasRef.current) {
        canvasRef.current.removeEventListener('wheel', handleWheel);
      }

      if (animationIdRef.current) {
        cancelAnimationFrame(animationIdRef.current);
      }

      controls.dispose();
      renderer.dispose();

      if (canvasRef.current && renderer.domElement.parentNode === canvasRef.current) {
        canvasRef.current.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Update entities in scene when they change
  useEffect(() => {
    if (!sceneRef.current || !canvasRef.current) return;

    updateSceneWithEntities(sceneRef.current, entities, visibleLayersSet);

    // Fit camera to VISIBLE entities only - BUT ONLY ON FIRST LOAD!
    // Don't re-fit when user has zoomed/panned
    if (entities.length > 0 && cameraRef.current && !cameraRef.current.userData.userInteracted) {
      // Filter entities by visible layers
      const visibleEntities = entities.filter(entity => visibleLayersSet.has(entity.layer));

      if (visibleEntities.length > 0) {
        const aspect = canvasRef.current!.clientWidth / canvasRef.current!.clientHeight;
        fitCameraToEntities(visibleEntities, cameraRef.current, aspect);

        console.log(`🎯 Fitted camera to entities`);

        // CRITICAL FIX: Force a tiny zoom to trigger material compilation and rendering
        // This fixes the issue where entities don't show until first manual zoom
        setTimeout(() => {
          if (cameraRef.current && rendererRef.current && sceneRef.current) {
            const cam = cameraRef.current;
            cam.left *= 1.001; // Tiny zoom (0.1%)
            cam.right *= 1.001;
            cam.top *= 1.001;
            cam.bottom *= 1.001;
            cam.updateProjectionMatrix();
            rendererRef.current.render(sceneRef.current, cam);
            console.log('🔧 Forced initial render to show entities');
          }
        }, 100);

        // Mark as interacted so we don't re-fit on subsequent renders
        cameraRef.current.userData.userInteracted = true;
      }
    }
  }, [entities, visibleLayersKey]); // Use visibleLayersKey to avoid infinite loop

  // Clear first endpoint when switching tools
  useEffect(() => {
    if (activeTool !== 'MERGE') {
      setFirstEndpoint(null);
      if (sceneRef.current) {
        clearEndpointHighlights(sceneRef.current);
      }
    }
  }, [activeTool]);

  // NOTE: Mouse event handlers moved to first useEffect (same pattern as wheel handler that works)

  return (
    <Box
      ref={canvasRef}
      onMouseDown={handleCanvasMouseDown}
      onMouseMove={handleCanvasMouseMove}
      onMouseUp={handleCanvasMouseUp}
      onMouseLeave={handleCanvasMouseLeave}
      onContextMenu={handleCanvasContextMenu}
      sx={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        '& canvas': {
          display: 'block',
        },
      }}
    >
      {/* Selection box overlay - only show when dragging with LEFT mouse button */}
      {isDragging && !isPanningRef.current && dragStart && dragEnd && (
        <Box
          sx={{
            position: 'absolute',
            left: Math.min(dragStart.x, dragEnd.x),
            top: Math.min(dragStart.y, dragEnd.y),
            width: Math.abs(dragEnd.x - dragStart.x),
            height: Math.abs(dragEnd.y - dragStart.y),
            border: '2px dashed #2196f3',
            backgroundColor: 'rgba(33, 150, 243, 0.1)',
            pointerEvents: 'none',
            zIndex: 1000,
          }}
        />
      )}
    </Box>
  );
}
