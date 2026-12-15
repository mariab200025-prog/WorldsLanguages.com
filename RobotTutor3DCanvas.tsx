import { useEffect, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { LipSyncVisemes } from '../utils/lipSyncEngine';
import {
  computeRobotRigPose,
  type RobotGlowTone,
  type RobotTutorState,
} from '../utils/robotRigMath';

export interface RobotTutor3DCanvasProps {
  tutorState: RobotTutorState;
  visemesRef?: MutableRefObject<LipSyncVisemes>;
  isAudioSpeaking: boolean;
  micEnergyRef?: MutableRefObject<number>;
  pointerRef: MutableRefObject<{ x: number; y: number }>;
  interactive?: boolean;
  isQuestion?: boolean;
  onModelReady?: () => void;
  onModelError?: () => void;
}

function getToneColorHex(tone: RobotGlowTone): number {
  switch (tone) {
    case 'emerald':
      return 0x10e09e;
    case 'amber':
      return 0xf5b234;
    case 'violet':
      return 0x8b5cf6;
    case 'cyan':
    default:
      return 0x1ad4ff;
  }
}

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = (probeCanvas.getContext('webgl2') ||
      probeCanvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    const lose = gl.getExtension('WEBGL_lose_context');
    lose?.loseContext();
    return /SwiftShader|llvmpipe|Software Rasterizer|WARP/i.test(renderer);
  } catch {
    return true;
  }
}

function createWallPlaqueTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 460;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#071329';
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle ambient gradient
  const grad = ctx.createRadialGradient(512, 230, 30, 512, 230, 520);
  grad.addColorStop(0, 'rgba(14, 165, 233, 0.26)');
  grad.addColorStop(1, 'rgba(7, 19, 41, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);

  // Glowing frame border
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(24, 24, c.width - 48, c.height - 48, 34);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(186, 230, 253, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(42, 42, c.width - 84, c.height - 84, 24);
  ctx.stroke();

  ctx.fillStyle = '#e0f2fe';
  ctx.font = '600 44px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('— Made by —', 512, 130);

  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 108px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('Sajid Khan', 512, 248);

  ctx.fillStyle = '#93c5fd';
  ctx.font = '600 32px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('LINGOVERSE AI · 3D TUTOR STUDIO', 512, 355);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createMonitorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 380;
  const ctx = c.getContext('2d')!;

  const sky = ctx.createLinearGradient(0, 0, 0, 380);
  sky.addColorStop(0, '#0f2f66');
  sky.addColorStop(0.55, '#1d4ed8');
  sky.addColorStop(1, '#0c1c3a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 640, 380);

  // Stylized mountain silhouette & lake reflection matching studio aesthetic
  ctx.fillStyle = '#1e3a8a';
  ctx.beginPath();
  ctx.moveTo(0, 225);
  ctx.lineTo(130, 140);
  ctx.lineTo(260, 200);
  ctx.lineTo(400, 120);
  ctx.lineTo(540, 185);
  ctx.lineTo(640, 150);
  ctx.lineTo(640, 250);
  ctx.lineTo(0, 250);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
  ctx.fillRect(0, 250, 640, 130);

  // Subtle waveform bars
  ctx.fillStyle = '#38bdf8';
  for (let i = 0; i < 24; i += 1) {
    const h = 14 + Math.round((Math.sin(i * 0.7) * 0.5 + 0.5) * 46);
    ctx.fillRect(110 + i * 18, 315 - h / 2, 10, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function buildStudioEnvironmentGroup(maxAnisotropy: number): {
  group: THREE.Group;
  micRingMat: THREE.MeshStandardMaterial;
  signMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  group.name = 'StudioEnvironment';

  // Ground floor
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x0b1528,
    roughness: 0.78,
    metalness: 0.15,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 7), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  group.add(floor);

  // Subtle floor grid accent rug
  const rug = new THREE.Mesh(
    new THREE.CircleGeometry(1.15, 48),
    new THREE.MeshStandardMaterial({
      color: 0x10203d,
      roughness: 0.65,
      metalness: 0.25,
    })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, 0.004, 0.02);
  rug.receiveShadow = true;
  group.add(rug);

  // Radial contact shadow disc directly beneath character boots
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sctx = shadowCanvas.getContext('2d')!;
  const sg = sctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  sg.addColorStop(0, 'rgba(2, 6, 23, 0.62)');
  sg.addColorStop(0.65, 'rgba(2, 6, 23, 0.22)');
  sg.addColorStop(1, 'rgba(2, 6, 23, 0)');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 0, 128, 128);
  const contactTex = new THREE.CanvasTexture(shadowCanvas);
  const contactDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 0.72),
    new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
    })
  );
  contactDisc.rotation.x = -Math.PI / 2;
  contactDisc.position.set(0, 0.008, 0.02);
  group.add(contactDisc);

  // Back Studio Wall
  const backWall = new THREE.Mesh(
    new THREE.BoxGeometry(8.6, 4.2, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x16233b, roughness: 0.85, metalness: 0.08 })
  );
  backWall.position.set(0, 2.0, -1.25);
  backWall.receiveShadow = true;
  group.add(backWall);

  // Cobalt vertical LED light strips flanking character
  const stripMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.5,
  });
  for (const sx of [-0.66, 0.66]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 3.3, 0.028), stripMat);
    strip.position.set(sx, 1.65, -1.17);
    group.add(strip);
  }

  // "Made by Sajid Khan" wall display plaque (right-center behind desk)
  const plaqueTex = createWallPlaqueTexture(maxAnisotropy);
  const signMat = new THREE.MeshStandardMaterial({
    map: plaqueTex,
    emissiveMap: plaqueTex,
    emissive: new THREE.Color(0x93c5fd),
    emissiveIntensity: 0.62,
    roughness: 0.28,
    metalness: 0.15,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const signFrame = new THREE.Mesh(
    new THREE.BoxGeometry(1.16, 0.54, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x091326, roughness: 0.4, metalness: 0.45 })
  );
  signFrame.position.set(1.15, 1.82, -1.16);
  group.add(signFrame);

  const signFace = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.49), signMat);
  signFace.position.set(1.15, 1.82, -1.135);
  group.add(signFace);

  // Left Bookshelf Group (books + warm lamp + potted plant)
  const shelfGroup = new THREE.Group();
  shelfGroup.position.set(-1.32, 0, -0.92);
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0x223252, roughness: 0.65 });
  const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.3, 0.36), shelfMat);
  sideL.position.set(-0.56, 1.15, 0);
  const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.3, 0.36), shelfMat);
  sideR.position.set(0.56, 1.15, 0);
  shelfGroup.add(sideL, sideR);

  for (const sy of [0.55, 1.2, 1.85]) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.045, 0.36), shelfMat);
    plank.position.set(0, sy, 0);
    plank.receiveShadow = true;
    shelfGroup.add(plank);

    const underGlow = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.014, 0.02), stripMat);
    underGlow.position.set(0, sy - 0.025, 0.16);
    shelfGroup.add(underGlow);
  }

  // Row of colorful books on middle shelf
  const bookColors = [0x1d4ed8, 0xd97706, 0x0f766e, 0xb91c1c, 0x334155, 0x2563eb];
  bookColors.forEach((col, idx) => {
    const book = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.24 + (idx % 3) * 0.03, 0.2),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.6 })
    );
    book.position.set(-0.42 + idx * 0.072, 1.35 + (idx % 3) * 0.015, 0.02);
    shelfGroup.add(book);
  });

  // Warm geometric lamp on middle shelf
  const warmLamp = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.11, 0),
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.35,
      roughness: 0.25,
    })
  );
  warmLamp.position.set(0.14, 1.33, 0.04);
  shelfGroup.add(warmLamp);

  // Ceramic plant pot on left shelf & floor
  const potMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.55 });
  for (const [px, py, pz, scale] of [
    [0.37, 1.29, 0.04, 0.72],
    [-0.18, 0.18, 0.55, 1.15],
  ] as const) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.1 * scale, 0.075 * scale, 0.18 * scale, 14), potMat);
    pot.position.set(px, py, pz);
    shelfGroup.add(pot);
    for (let l = 0; l < 5; l += 1) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.065 * scale, 8, 6), leafMat);
      leaf.scale.set(0.65, 1.35, 0.45);
      const a = (l / 5) * Math.PI * 2;
      leaf.position.set(
        px + Math.cos(a) * 0.06 * scale,
        py + 0.15 * scale,
        pz + Math.sin(a) * 0.06 * scale
      );
      leaf.rotation.z = Math.cos(a) * -0.45;
      shelfGroup.add(leaf);
    }
  }
  group.add(shelfGroup);

  // Right Desk + Monitor + Desk Lamp
  const deskGroup = new THREE.Group();
  deskGroup.position.set(1.22, 0, -0.78);
  const deskMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.3 });
  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.05, 0.62), deskMat);
  deskTop.position.set(0, 0.74, 0);
  deskTop.receiveShadow = true;
  deskGroup.add(deskTop);

  const deskUnderStrip = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.016, 0.02), stripMat);
  deskUnderStrip.position.set(0, 0.71, 0.31);
  deskGroup.add(deskUnderStrip);

  const monitorTex = createMonitorTexture(maxAnisotropy);
  const monitorFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 0.5, 0.03),
    new THREE.MeshStandardMaterial({ color: 0x090e1a, roughness: 0.35, metalness: 0.5 })
  );
  monitorFrame.position.set(-0.04, 1.12, -0.14);
  deskGroup.add(monitorFrame);

  const monitorScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.79, 0.45),
    new THREE.MeshStandardMaterial({
      map: monitorTex,
      emissiveMap: monitorTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.45,
      roughness: 0.25,
    })
  );
  monitorScreen.position.set(-0.04, 1.12, -0.123);
  deskGroup.add(monitorScreen);

  const monitorStand = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.2, 10), deskMat);
  monitorStand.position.set(-0.04, 0.85, -0.14);
  deskGroup.add(monitorStand);

  const keyboard = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.018, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4 })
  );
  keyboard.position.set(-0.04, 0.775, 0.08);
  deskGroup.add(keyboard);

  // Small desk planter
  const deskPot = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.055, 0.12, 12), potMat);
  deskPot.position.set(0.49, 0.82, -0.04);
  deskGroup.add(deskPot);
  for (let l = 0; l < 4; l += 1) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), leafMat);
    leaf.scale.set(0.7, 1.3, 0.5);
    const a = (l / 4) * Math.PI * 2;
    leaf.position.set(0.49 + Math.cos(a) * 0.04, 0.92, -0.04 + Math.sin(a) * 0.04);
    deskGroup.add(leaf);
  }
  group.add(deskGroup);

  // Studio Boom Microphone (foreground left, reactive cyan/emerald LED ring)
  const micGroup = new THREE.Group();
  micGroup.position.set(-0.62, 1.16, 0.34);
  micGroup.rotation.set(0.18, 0.42, -0.42);
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.35, metalness: 0.75 });

  const boomArm = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.72, 10), darkMetal);
  boomArm.rotation.z = 0.72;
  boomArm.position.set(-0.34, 0.18, -0.05);
  micGroup.add(boomArm);

  const micBody = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.044, 0.16, 16), darkMetal);
  micGroup.add(micBody);

  const micFoam = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.052, 0.1, 6, 14),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.95 })
  );
  micFoam.position.set(0, 0.11, 0);
  micGroup.add(micFoam);

  const micRingMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.1,
    roughness: 0.2,
  });
  const micRing = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 10, 24), micRingMat);
  micRing.rotation.x = Math.PI / 2;
  micRing.position.set(0, 0.032, 0);
  micGroup.add(micRing);

  group.add(micGroup);

  return { group, micRingMat, signMat };
}

export function RobotTutor3DCanvas({
  tutorState,
  visemesRef,
  isAudioSpeaking,
  micEnergyRef,
  pointerRef,
  interactive = true,
  isQuestion = false,
  onModelReady,
  onModelError,
}: RobotTutor3DCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);

  const stateStartRef = useRef<{ state: RobotTutorState; at: number }>({
    state: tutorState,
    at: performance.now(),
  });
  const livePropsRef = useRef({
    tutorState,
    isAudioSpeaking,
    visemesRef,
    micEnergyRef,
    isQuestion,
    interactive,
  });
  livePropsRef.current = {
    tutorState,
    isAudioSpeaking,
    visemesRef,
    micEnergyRef,
    isQuestion,
    interactive,
  };

  const callbacksRef = useRef({ onModelReady, onModelError });
  callbacksRef.current = { onModelReady, onModelError };

  useEffect(() => {
    if (stateStartRef.current.state !== tutorState) {
      stateStartRef.current = { state: tutorState, at: performance.now() };
    }
  }, [tutorState]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    const container = containerRef.current;
    if (!mount || !container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      powerPreference: isSoftwareGl ? 'low-power' : 'high-performance',
    });
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    if (!isSoftwareGl) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    const initialRect = mount.getBoundingClientRect();
    const initW = Math.max(320, Math.round(initialRect.width || 640));
    const initH = Math.max(180, Math.round(initialRect.height || 360));
    renderer.setSize(initW, initH, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.setAttribute('data-testid', 'robot-tutor-canvas');
    renderer.domElement.setAttribute(
      'aria-label',
      'LingoBot interactive 3D female AI language tutor'
    );
    mount.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x071022);
    scene.fog = new THREE.FogExp2(0x071022, 0.065);

    const camera = new THREE.PerspectiveCamera(36, initW / initH, 0.1, 40);
    camera.position.set(0.04, 1.32, 2.88);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.04, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.minAzimuthAngle = -0.35;
    controls.maxAzimuthAngle = 0.35;
    controls.minPolarAngle = Math.PI * 0.36;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.enabled = Boolean(livePropsRef.current.interactive);
    controls.update();

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();

    // 3-point balanced studio lighting + cool cyan rim light
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5ec, 1.65);
    keyLight.position.set(2.2, 3.1, 2.8);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 10;
      keyLight.shadow.camera.left = -2.2;
      keyLight.shadow.camera.right = 2.2;
      keyLight.shadow.camera.top = 2.4;
      keyLight.shadow.camera.bottom = -0.5;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x7dd3fc, 0.9);
    fillLight.position.set(-2.4, 1.8, 1.9);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.25);
    rimLight.position.set(0.2, 2.1, -2.1);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const { group: studioGroup, micRingMat } = buildStudioEnvironmentGroup(maxAniso);
    scene.add(studioGroup);

    // Bone, Morph, and Glow material handles populated when GLB finishes loading
    let rigRoot: THREE.Object3D | null = null;
    const bonesByName = new Map<string, THREE.Bone>();
    const restQuats = new Map<string, THREE.Quaternion>();
    const restPositions = new Map<string, THREE.Vector3>();
    let headFaceMesh: THREE.Mesh | null = null;
    const glowMaterials: THREE.MeshStandardMaterial[] = [];

    let disposed = false;
    let modelLoaded = false;

    const loader = new GLTFLoader();
    loader.load(
      '/models/lingobot-female.glb',
      (gltf) => {
        if (disposed) {
          gltf.scene.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (m.geometry) m.geometry.dispose();
          });
          return;
        }
        rigRoot = gltf.scene;
        rigRoot.position.set(0, 0, 0);

        rigRoot.traverse((obj) => {
          if ((obj as THREE.Bone).isBone) {
            const b = obj as THREE.Bone;
            bonesByName.set(b.name, b);
            restQuats.set(b.name, b.quaternion.clone());
            restPositions.set(b.name, b.position.clone());
          }
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.castShadow = !isSoftwareGl;
            mesh.receiveShadow = !isSoftwareGl;
            mesh.frustumCulled = false;

            if (mesh.name === 'HeadFaceMesh' && mesh.morphTargetDictionary) {
              headFaceMesh = mesh;
            }
            if (
              mesh.name === 'ChestCoreGlow' ||
              mesh.name === 'HeadphoneLedL' ||
              mesh.name === 'HeadphoneLedR'
            ) {
              const mat = mesh.material as THREE.MeshStandardMaterial;
              if (mat && 'emissive' in mat) {
                glowMaterials.push(mat);
              }
            }
          }
        });

        scene.add(rigRoot);
        modelLoaded = true;
        container.dataset.rigLoaded = 'true';
        callbacksRef.current.onModelReady?.();
        if (!document.hidden && inViewport) {
          startLoop();
        }
      },
      undefined,
      () => {
        if (!disposed) {
          container.dataset.rigLoaded = 'error';
          callbacksRef.current.onModelError?.();
        }
      }
    );

    // Pre-allocated scratch math objects (zero GC churn inside tick)
    const _euler = new THREE.Euler(0, 0, 0, 'XYZ');
    const _deltaQuat = new THREE.Quaternion();
    const _targetColor = new THREE.Color();

    const applyBoneDelta = (name: string, rx: number, ry: number, rz: number) => {
      const bone = bonesByName.get(name);
      const rest = restQuats.get(name);
      if (!bone || !rest) return;
      _euler.set(rx, ry, rz, 'XYZ');
      _deltaQuat.setFromEuler(_euler);
      bone.quaternion.copy(rest).multiply(_deltaQuat);
    };

    const setMorph = (name: string, value: number) => {
      if (!headFaceMesh?.morphTargetDictionary || !headFaceMesh.morphTargetInfluences) return;
      const idx = headFaceMesh.morphTargetDictionary[name];
      if (idx !== undefined) {
        headFaceMesh.morphTargetInfluences[idx] = Math.max(0, Math.min(1, value));
      }
    };

    let rafId = 0;
    let cooldownTimer: number | null = null;
    let inViewport = true;
    let lastMouthReported = -1;
    const startMs = performance.now();

    const glCtx = isSoftwareGl ? (renderer.getContext() as WebGL2RenderingContext) : null;
    const afterDraw = (onReady: () => void) => {
      if (!glCtx || typeof glCtx.fenceSync !== 'function') {
        rafId = window.requestAnimationFrame(onReady);
        return;
      }
      const sync = glCtx.fenceSync(glCtx.SYNC_GPU_COMMANDS_COMPLETE, 0);
      glCtx.flush();
      const poll = () => {
        if (disposed) {
          if (sync) glCtx.deleteSync(sync);
          return;
        }
        if (
          sync &&
          glCtx.clientWaitSync(sync, 0, 0) === glCtx.TIMEOUT_EXPIRED
        ) {
          rafId = window.requestAnimationFrame(poll);
          return;
        }
        if (sync) glCtx.deleteSync(sync);
        cooldownTimer = window.setTimeout(() => {
          cooldownTimer = null;
          if (!disposed) onReady();
        }, 80);
      };
      rafId = window.requestAnimationFrame(poll);
    };

    const renderFrame = (nowMs: number) => {
      if (disposed || document.hidden || !inViewport) return;

      const {
        tutorState: activeState,
        isAudioSpeaking: speakingNow,
        visemesRef: vRef,
        micEnergyRef: mRef,
        isQuestion: questionNow,
        interactive: interactiveNow,
      } = livePropsRef.current;

      controls.enabled = Boolean(interactiveNow);
      controls.update();

      const elapsedSec = (nowMs - startMs) / 1000;
      const stateElapsedSec = Math.max(0, (nowMs - stateStartRef.current.at) / 1000);

      const pose = computeRobotRigPose({
        state: activeState,
        elapsedSec,
        stateElapsedSec,
        visemes: vRef?.current ?? null,
        isAudioSpeaking: speakingNow,
        micEnergy: mRef?.current ?? 0,
        pointerX: pointerRef.current.x,
        pointerY: pointerRef.current.y,
        isQuestion: questionNow,
        reducedMotion,
      });

      if (modelLoaded) {
        // 1. Torso / Spine / Chest breathing & subtle lean
        const hipsBone = bonesByName.get('Hips');
        const hipsRest = restPositions.get('Hips');
        if (hipsBone && hipsRest) {
          hipsBone.position.set(
            hipsRest.x + pose.torsoLeanX * 0.0018,
            hipsRest.y + pose.torsoBreathY * 0.0014,
            hipsRest.z
          );
        }
        applyBoneDelta('Spine', pose.torsoLeanPitch * 0.55, 0, -pose.torsoLeanX * 0.006);
        applyBoneDelta('Chest', pose.torsoLeanPitch * 0.45, pose.headYaw * 0.18, pose.headRoll * 0.16);

        // 2. Neck, Head & Articulated 3D Eyes
        applyBoneDelta('Neck', pose.headPitch * 0.35, pose.headYaw * 0.4, pose.headRoll * 0.35);
        applyBoneDelta('Head', pose.headPitch * 0.85, pose.headYaw * 0.85, -pose.headRoll * 0.85);
        applyBoneDelta('EyeL', pose.eyeGazeY * 0.18, pose.eyeGazeX * 0.24, 0);
        applyBoneDelta('EyeR', pose.eyeGazeY * 0.18, pose.eyeGazeX * 0.24, 0);

        // 3. Jaw & 11 Facial Morph Targets (jawOpen is strictly 0 when silent!)
        applyBoneDelta('JawBone', pose.mouthOpen * 0.18, 0, 0);
        setMorph('jawOpen', pose.mouthOpen);
        setMorph('mouthSmile', pose.mouthSmile);
        setMorph('mouthWide', pose.mouthWide);
        setMorph('mouthRound', pose.mouthRound);
        setMorph('upperLipLift', pose.upperLipLift);
        setMorph('blinkLeft', pose.blinkAmount);
        setMorph('blinkRight', pose.blinkAmount);
        setMorph('browUp', Math.max(0, -pose.browOffsetY * 0.28));
        setMorph('browSad', Math.max(0, -pose.browTilt * 2.5));
        setMorph('eyeLookX', pose.eyeGazeX * 0.6);
        setMorph('eyeLookY', -pose.eyeGazeY * 0.6);

        // 4. Articulated Right Arm (-X, viewer-left) & Left Arm (+X, viewer-right)
        // Note: rx < 0 lifts -Y arm forward (+Z); for Right (-X) rz < 0 abducts outward, for Left (+X) rz > 0 abducts outward.
        let rUpperX = -0.14;
        let rUpperZ = -0.12;
        let rForeX = -0.26;
        let rHandZ = 0;

        if (pose.rightArmMode === 'wave') {
          rUpperX = -0.75 - pose.rightArmRaise * 0.38;
          rUpperZ = -0.62 - pose.rightArmWaveAngle * 0.55;
          rForeX = -1.15;
          rHandZ = pose.rightArmWaveAngle * 0.7;
        } else if (pose.rightArmMode === 'thumbsUp') {
          rUpperX = -0.55;
          rUpperZ = -0.35;
          rForeX = -1.25;
        } else if (pose.rightArmMode === 'chinThink') {
          rUpperX = -0.62;
          rUpperZ = -0.05;
          rForeX = -1.62;
          rHandZ = 0.2;
        } else if (pose.rightArmMode === 'reassure') {
          rUpperX = -0.48;
          rUpperZ = -0.28 + pose.rightArmWaveAngle * 0.25;
          rForeX = -0.75;
        } else if (pose.rightArmMode === 'explain') {
          rUpperX = -0.42 - pose.rightArmRaise * 0.32;
          rUpperZ = -0.22 - Math.abs(pose.rightArmWaveAngle) * 0.25;
          rForeX = -0.82 + pose.rightArmWaveAngle * 0.35;
        } else {
          rUpperX = -0.12 - pose.rightArmRaise * 0.14;
          rForeX = -0.24 - pose.rightArmRaise * 0.1;
        }
        applyBoneDelta('UpperArmR', rUpperX, 0, rUpperZ);
        applyBoneDelta('ForearmR', rForeX, 0.18, 0);
        applyBoneDelta('HandR', -0.08, 0, rHandZ);
        const rCurl = pose.rightArmMode === 'explain' ? 0.15 : 0.38;
        applyBoneDelta('IndexR', rCurl, 0, 0);
        applyBoneDelta('MidR', rCurl * 1.1, 0, 0);

        let lUpperX = -0.12;
        let lUpperZ = 0.12;
        let lForeX = -0.22;
        if (pose.leftArmMode === 'explain') {
          lUpperX = -0.38 - pose.leftArmRaise * 0.28;
          lUpperZ = 0.2 + Math.abs(pose.leftArmWaveAngle) * 0.22;
          lForeX = -0.76 - pose.leftArmWaveAngle * 0.3;
        } else {
          lUpperX = -0.1 - pose.leftArmRaise * 0.12;
          lForeX = -0.22 - pose.leftArmWaveAngle * 0.15;
        }
        applyBoneDelta('UpperArmL', lUpperX, 0, lUpperZ);
        applyBoneDelta('ForearmL', lForeX, -0.16, 0);
        const lCurl = pose.leftArmMode === 'explain' ? 0.16 : 0.36;
        applyBoneDelta('IndexL', lCurl, 0, 0);
        applyBoneDelta('MidL', lCurl * 1.1, 0, 0);

        // 5. Reactive LED Glow (Chest reactor, Headset LEDs, Studio Boom Mic Ring)
        _targetColor.setHex(getToneColorHex(pose.glowTone));
        for (const mat of glowMaterials) {
          mat.emissive.copy(_targetColor);
          mat.emissiveIntensity = 0.75 + pose.chestGlowIntensity * 0.85;
        }
        micRingMat.emissive.copy(_targetColor);
        micRingMat.emissiveIntensity = 0.55 + pose.micGlowIntensity * 1.15;
      }

      if (Math.abs(pose.mouthOpen - lastMouthReported) > 0.02 || (pose.mouthOpen === 0 && lastMouthReported !== 0)) {
        lastMouthReported = pose.mouthOpen;
        container.dataset.mouthOpen = pose.mouthOpen.toFixed(3);
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(() => renderFrame(performance.now()));
      } else {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const startLoop = () => {
      if (disposed || document.hidden || !inViewport) return;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (cooldownTimer !== null) {
        window.clearTimeout(cooldownTimer);
        cooldownTimer = null;
      }
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (cooldownTimer !== null) {
        window.clearTimeout(cooldownTimer);
        cooldownTimer = null;
      }
    };

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || disposed) return;
      const w = Math.max(320, Math.round(entry.contentRect.width));
      const h = Math.max(180, Math.round(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(mount);

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((e) => e.isIntersecting);
        inViewport = visible;
        if (visible && !document.hidden) {
          startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: 0.05 }
    );
    intersectionObserver.observe(container);

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else if (inViewport) {
        startLoop();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    startLoop();

    return () => {
      disposed = true;
      stopLoop();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      controls.dispose();
      envRT.dispose();
      pmremGenerator.dispose();
      scene.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const matOrArr = m.material;
        if (Array.isArray(matOrArr)) {
          matOrArr.forEach((mat) => {
            const std = mat as THREE.MeshStandardMaterial;
            std.map?.dispose();
            std.emissiveMap?.dispose();
            mat.dispose();
          });
        } else if (matOrArr) {
          const std = matOrArr as THREE.MeshStandardMaterial;
          std.map?.dispose();
          std.emissiveMap?.dispose();
          matOrArr.dispose();
        }
      });
      renderer.dispose();
      mount.replaceChildren();
    };
  }, [pointerRef]);

  return (
    <div ref={containerRef} data-rig-loaded="false" data-mouth-open="0.000" className="w-full">
      <div
        ref={canvasMountRef}
        className="w-full aspect-[1672/941] touch-pan-y select-none"
      />
    </div>
  );
}

export default RobotTutor3DCanvas;
