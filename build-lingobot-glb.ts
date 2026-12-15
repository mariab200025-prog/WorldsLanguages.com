/**
 * Procedural generator for LingoBot's rigged female 3D character model:
 * `/public/models/lingobot-female.glb`
 *
 * Includes:
 * - 28 articulated skeleton bones (Hips, Spine, Chest, Neck, Head, JawBone, EyeL, EyeR,
 *   HairCrown, Clavicle/UpperArm/Forearm/Hand + Index/Mid/Thumb fingers L/R, ThighL/R)
 * - 11 facial morph targets on the head/face mesh:
 *   jawOpen, mouthSmile, mouthWide, mouthRound, upperLipLift,
 *   blinkLeft, blinkRight, browUp, browSad, eyeLookX, eyeLookY
 * - Stylized female AI tutor silhouette: warm feminine face, espresso brows & parted
 *   rose lips, interior oral teeth/cavity, articulated 3D sapphire-hazel eyes, wavy dark-brown
 *   half-up hair with sapphire floral hair clip, drop earrings, pearl-white & cobalt-cyan
 *   sculpted AI tutor dress/armor torso, chest core ring, and articulated arms & fingers.
 */

import fs from 'fs';
import path from 'path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

// Minimal FileReader shim so Three.js GLTFExporter binary (.glb) export runs cleanly in Node 22+
if (typeof globalThis.FileReader === 'undefined') {
  class NodeFileReader {
    result: ArrayBuffer | string | null = null;
    onloadend: ((ev?: unknown) => void) | null = null;
    onload: ((ev?: unknown) => void) | null = null;
    onerror: ((ev?: unknown) => void) | null = null;

    readAsArrayBuffer(blob: Blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          this.onload?.();
          this.onloadend?.();
        })
        .catch((err) => {
          this.onerror?.(err);
        });
    }

    readAsDataURL(blob: Blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
          this.onload?.();
          this.onloadend?.();
        })
        .catch((err) => {
          this.onerror?.(err);
        });
    }
  }
  (globalThis as unknown as { FileReader: unknown }).FileReader = NodeFileReader;
}

const MORPH_NAMES = [
  'jawOpen',
  'mouthSmile',
  'mouthWide',
  'mouthRound',
  'upperLipLift',
  'blinkLeft',
  'blinkRight',
  'browUp',
  'browSad',
  'eyeLookX',
  'eyeLookY',
] as const;

type MorphName = (typeof MORPH_NAMES)[number];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function gaussian2(dx: number, dy: number, sx: number, sy: number): number {
  const u = dx / sx;
  const v = dy / sy;
  return Math.exp(-(u * u + v * v));
}

function mixColor(
  target: THREE.Color,
  a: THREE.Color,
  b: THREE.Color,
  t: number
): THREE.Color {
  target.copy(a).lerp(b, Math.max(0, Math.min(1, t)));
  return target;
}

/**
 * Builds the sculpted female head mesh with vertex colors (skin, blush, brows, rose lips,
 * eyelid shading) and all 11 calibrated facial morph targets.
 * Coordinates are in Head-bone local space where (0, 0.11, 0) is head center.
 */
function createSculptedFaceMesh(): THREE.Mesh {
  const geom = new THREE.SphereGeometry(0.118, 36, 26);
  const posAttr = geom.attributes.position as THREE.BufferAttribute;
  const count = posAttr.count;

  const colors = new Float32Array(count * 3);
  const morphArrays: Record<MorphName, Float32Array> = {
    jawOpen: new Float32Array(count * 3),
    mouthSmile: new Float32Array(count * 3),
    mouthWide: new Float32Array(count * 3),
    mouthRound: new Float32Array(count * 3),
    upperLipLift: new Float32Array(count * 3),
    blinkLeft: new Float32Array(count * 3),
    blinkRight: new Float32Array(count * 3),
    browUp: new Float32Array(count * 3),
    browSad: new Float32Array(count * 3),
    eyeLookX: new Float32Array(count * 3),
    eyeLookY: new Float32Array(count * 3),
  };

  const skinBase = new THREE.Color(0xefb497);
  const skinBlush = new THREE.Color(0xe57a74);
  const skinShadow = new THREE.Color(0xd29177);
  const lipColor = new THREE.Color(0xcf4d5b);
  const innerLip = new THREE.Color(0x9e3240);
  const browColor = new THREE.Color(0x2c1810);
  const lashColor = new THREE.Color(0x1e110d);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    let x = posAttr.getX(i);
    let y = posAttr.getY(i);
    let z = posAttr.getZ(i);

    // Sculpt sleek feminine cranial/jaw proportions around local center
    x *= 0.84;
    y *= 1.09;
    z *= 0.93;

    // Taper lower jaw & rounded delicate chin
    if (y < 0.01) {
      const chinT = smoothstep(0.01, -0.122, y);
      x *= 1 - chinT * 0.38;
      z *= 1 - chinT * 0.14;
      if (z > 0) {
        z += chinT * 0.013 * Math.exp(-(x * x) / 0.002);
      }
    }

    // Cheekbone lift
    if (z > 0.02) {
      const cheekL = gaussian2(x + 0.042, y - 0.002, 0.027, 0.022);
      const cheekR = gaussian2(x - 0.042, y - 0.002, 0.027, 0.022);
      z += (cheekL + cheekR) * 0.011;
    }

    // Gentle feminine nose bridge & tip
    const isFront = z > 0.025;
    if (isFront) {
      const noseBridge = gaussian2(x, y - 0.004, 0.01, 0.024);
      const noseTip = gaussian2(x, y + 0.018, 0.011, 0.009);
      z += noseBridge * 0.012 + noseTip * 0.016;

      // Slight eye socket recesses so 3D eyes sit cleanly inside orbits
      const orbitL = gaussian2(x + 0.034, y - 0.014, 0.019, 0.014);
      const orbitR = gaussian2(x - 0.034, y - 0.014, 0.019, 0.014);
      z -= (orbitL + orbitR) * 0.017;

      // Subtle sculpted upper & lower lip pillow
      const mouthMask = gaussian2(x, y + 0.055, 0.026, 0.012);
      const upperLip = gaussian2(x, y + 0.049, 0.021, 0.0058);
      const lowerLip = gaussian2(x, y + 0.06, 0.019, 0.0064);
      const lipPartSeam = gaussian2(x, y + 0.0545, 0.021, 0.0022);
      z += (upperLip + lowerLip) * 0.009 - lipPartSeam * 0.0045;

      // Sculpted brow ridges above eyes
      const browArcL = gaussian2(x + 0.035, y - 0.037 - 0.004 * (1 - Math.abs(x + 0.035) * 28), 0.019, 0.0042);
      const browArcR = gaussian2(x - 0.035, y - 0.037 - 0.004 * (1 - Math.abs(x - 0.035) * 28), 0.019, 0.0042);
      z += (browArcL + browArcR) * 0.004;

      // Vertex colors
      tmpColor.copy(skinBase);
      const blushW = (gaussian2(x + 0.045, y + 0.016, 0.022, 0.015) + gaussian2(x - 0.045, y + 0.016, 0.022, 0.015)) * 0.6;
      mixColor(tmpColor, tmpColor, skinBlush, blushW);
      mixColor(tmpColor, tmpColor, skinShadow, smoothstep(-0.04, -0.122, y) * 0.25);

      const lipW = Math.min(1, (upperLip + lowerLip) * 1.25);
      mixColor(tmpColor, tmpColor, lipColor, lipW);
      mixColor(tmpColor, tmpColor, innerLip, Math.min(1, lipPartSeam * 0.85));

      const browW = Math.min(1, (browArcL + browArcR) * 1.55);
      mixColor(tmpColor, tmpColor, browColor, browW);

      const upperLashL = gaussian2(x + 0.034, y - 0.025, 0.018, 0.0036);
      const upperLashR = gaussian2(x - 0.034, y - 0.025, 0.018, 0.0036);
      mixColor(tmpColor, tmpColor, lashColor, Math.min(1, (upperLashL + upperLashR) * 1.1));

      // Keep mouth corners crisp
      void mouthMask;
    } else {
      tmpColor.copy(skinBase).lerp(skinShadow, 0.2);
    }

    // Offset entire head so Head bone origin (0, 0, 0) sits cleanly at neck-top pivot (chin is ~ +0.02)
    const baseY = y + 0.125;
    posAttr.setXYZ(i, x, baseY, z);

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;

    // --- Calibrate Morph Target Deltas (base position + delta) ---
    const setDelta = (name: MorphName, dx: number, dy: number, dz: number) => {
      morphArrays[name][i * 3] = x + dx;
      morphArrays[name][i * 3 + 1] = baseY + dy;
      morphArrays[name][i * 3 + 2] = z + dz;
    };

    if (isFront) {
      const lowerFaceWeight = smoothstep(-0.045, -0.072, y) * smoothstep(0.068, 0.022, Math.abs(x));
      const lowerLipWeight = gaussian2(x, y + 0.062, 0.026, 0.012);
      const upperLipWeight = gaussian2(x, y + 0.05, 0.024, 0.009);
      const cornerWeight =
        (gaussian2(x + 0.024, y + 0.056, 0.014, 0.011) +
          gaussian2(x - 0.024, y + 0.056, 0.014, 0.011)) *
        1.0;

      // 1. jawOpen: drop lower lip + chin naturally
      setDelta(
        'jawOpen',
        0,
        -(lowerFaceWeight * 0.024 + lowerLipWeight * 0.016),
        -(lowerFaceWeight * 0.006)
      );

      // 2. mouthSmile: lift mouth corners gently & slightly widen
      const cornerSign = x >= 0 ? 1 : -1;
      setDelta('mouthSmile', cornerSign * cornerWeight * 0.007, cornerWeight * 0.0085, -cornerWeight * 0.002);

      // 3. mouthWide: lateral stretch for bright vowels
      setDelta('mouthWide', cornerSign * cornerWeight * 0.012, -cornerWeight * 0.001, -cornerWeight * 0.002);

      // 4. mouthRound: purse lips forward and inward for 'oh'/'oo'
      const mouthZone = Math.min(1, upperLipWeight + lowerLipWeight);
      setDelta('mouthRound', -x * mouthZone * 0.34, 0, mouthZone * 0.013);

      // 5. upperLipLift
      setDelta('upperLipLift', 0, upperLipWeight * 0.008, upperLipWeight * 0.003);

      // 6 & 7. blinkLeft (+X, character left) / blinkRight (-X, character right)
      const lidL = gaussian2(x - 0.036, y - 0.024, 0.019, 0.009);
      const lidR = gaussian2(x + 0.036, y - 0.024, 0.019, 0.009);
      setDelta('blinkLeft', 0, -lidL * 0.019, lidL * 0.011);
      setDelta('blinkRight', 0, -lidR * 0.019, lidR * 0.011);

      // 8 & 9. browUp / browSad
      const browZone =
        gaussian2(x + 0.037, y - 0.041, 0.024, 0.011) +
        gaussian2(x - 0.037, y - 0.041, 0.024, 0.011);
      const innerBrowWeight = smoothstep(0.055, 0.01, Math.abs(x));
      setDelta('browUp', 0, browZone * 0.011, 0);
      setDelta('browSad', 0, browZone * (innerBrowWeight > 0.45 ? 0.007 : -0.005), 0);

      // 10 & 11. eyeLookX / eyeLookY: subtle orbital micro-follow on surrounding lid skin
      const bothLids = lidL + lidR;
      setDelta('eyeLookX', bothLids * 0.003, 0, 0);
      setDelta('eyeLookY', 0, bothLids * 0.0025, 0);
    } else {
      for (const name of MORPH_NAMES) {
        setDelta(name, 0, 0, 0);
      }
    }
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.computeVertexNormals();

  geom.morphAttributes.position = MORPH_NAMES.map(
    (name) => new THREE.Float32BufferAttribute(morphArrays[name], 3)
  );

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.54,
    metalness: 0.01,
    sheen: 0.22,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color(0xfad2be),
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = 'HeadFaceMesh';
  mesh.morphTargetDictionary = {};
  MORPH_NAMES.forEach((name, idx) => {
    mesh.morphTargetDictionary![name] = idx;
  });
  mesh.morphTargetInfluences = new Array(MORPH_NAMES.length).fill(0);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Creates a detailed 3D eye sphere with sclera, sapphire-cyan iris ring, and deep pupil.
 */
function createEyeMesh(side: 'L' | 'R'): THREE.Mesh {
  const geom = new THREE.SphereGeometry(0.0175, 18, 14);
  const pos = geom.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const sclera = new THREE.Color(0xfbfcfe);
  const irisOuter = new THREE.Color(0x16447a);
  const irisInner = new THREE.Color(0x3898e6);
  const pupil = new THREE.Color(0x0c111b);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (z > 0) {
      const r = Math.hypot(x, y) / 0.0175;
      if (r < 0.25) {
        c.copy(pupil);
      } else if (r < 0.56) {
        const t = (r - 0.25) / 0.31;
        c.copy(irisInner).lerp(irisOuter, t);
      } else {
        c.copy(sclera);
      }
    } else {
      c.copy(sclera);
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.08,
    metalness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const eye = new THREE.Mesh(geom, mat);
  eye.name = `EyeMesh${side}`;
  return eye;
}

/**
 * Merges an array of static non-indexed or indexed BufferGeometries (all normalized with position, normal, uv)
 * into a single SkinnedMesh bound cleanly to skeleton bones via explicit bone weights per part.
 */
interface SkinnedPartSpec {
  geometry: THREE.BufferGeometry;
  boneIndex: number;
  secondaryBoneIndex?: number;
  secondaryWeight?: number;
  color: number;
}

function buildUnifiedSkinnedBody(
  parts: SkinnedPartSpec[],
  skeleton: THREE.Skeleton,
  material: THREE.Material,
  name: string
): THREE.SkinnedMesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];

  const tmpColor = new THREE.Color();

  for (const part of parts) {
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    g.computeVertexNormals();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    tmpColor.setHex(part.color);

    const w2 = part.secondaryBoneIndex !== undefined ? part.secondaryWeight ?? 0.25 : 0;
    const w1 = 1 - w2;
    const b2 = part.secondaryBoneIndex ?? 0;

    for (let i = 0; i < pos.count; i += 1) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
      skinIndices.push(part.boneIndex, b2, 0, 0);
      skinWeights.push(w1, w2, 0, 0);
    }
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  merged.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  merged.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const mesh = new THREE.SkinnedMesh(merged, material);
  mesh.name = name;
  mesh.bind(skeleton);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeTransformedSphere(
  r: number,
  sx: number,
  sy: number,
  sz: number,
  tx: number,
  ty: number,
  tz: number,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, 14, 10);
  g.scale(sx, sy, sz);
  if (rx || ry || rz) {
    g.rotateX(rx);
    g.rotateY(ry);
    g.rotateZ(rz);
  }
  g.translate(tx, ty, tz);
  return g;
}

function makeTransformedCapsule(
  r: number,
  len: number,
  tx: number,
  ty: number,
  tz: number,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.BufferGeometry {
  const g = new THREE.CapsuleGeometry(r, len, 6, 12);
  if (rx || ry || rz) {
    g.rotateX(rx);
    g.rotateY(ry);
    g.rotateZ(rz);
  }
  g.translate(tx, ty, tz);
  return g;
}

async function generateLingoBotGlb(): Promise<void> {
  const scene = new THREE.Scene();
  const rootGroup = new THREE.Group();
  rootGroup.name = 'LingoBotRig';
  scene.add(rootGroup);

  // --- Construct 28-Bone Humanoid Articulated Skeleton ---
  const bones: THREE.Bone[] = [];
  const boneIndexMap = new Map<string, number>();
  const addBone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    boneIndexMap.set(name, bones.length);
    bones.push(b);
    return b;
  };

  const Root = addBone('Root', rootGroup, 0, 0, 0);
  const Hips = addBone('Hips', Root, 0, 0.92, 0);
  const Spine = addBone('Spine', Hips, 0, 0.14, 0);
  const Chest = addBone('Chest', Spine, 0, 0.18, 0);
  const Neck = addBone('Neck', Chest, 0, 0.17, 0);
  const Head = addBone('Head', Neck, 0, 0.08, 0);
  const JawBone = addBone('JawBone', Head, 0, 0.055, 0.02);
  const EyeL = addBone('EyeL', Head, 0.036, 0.141, 0.089);
  const EyeR = addBone('EyeR', Head, -0.036, 0.141, 0.089);
  const HairCrown = addBone('HairCrown', Head, 0, 0.21, -0.015);

  // Left arm chain (+X is character's left in standard +Z facing)
  const ClavicleL = addBone('ClavicleL', Chest, 0.06, 0.12, 0);
  const UpperArmL = addBone('UpperArmL', ClavicleL, 0.125, -0.01, 0);
  const ForearmL = addBone('ForearmL', UpperArmL, 0.015, -0.24, 0.01);
  const HandL = addBone('HandL', ForearmL, 0, -0.22, 0.01);
  const IndexL = addBone('IndexL', HandL, 0.014, -0.055, 0.015);
  const MidL = addBone('MidL', HandL, 0, -0.06, 0.005);
  const ThumbL = addBone('ThumbL', HandL, -0.022, -0.03, 0.024);

  // Right arm chain (-X is viewer-left / character's right)
  const ClavicleR = addBone('ClavicleR', Chest, -0.06, 0.12, 0);
  const UpperArmR = addBone('UpperArmR', ClavicleR, -0.125, -0.01, 0);
  const ForearmR = addBone('ForearmR', UpperArmR, -0.015, -0.24, 0.01);
  const HandR = addBone('HandR', ForearmR, 0, -0.22, 0.01);
  const IndexR = addBone('IndexR', HandR, -0.014, -0.055, 0.015);
  const MidR = addBone('MidR', HandR, 0, -0.06, 0.005);
  const ThumbR = addBone('ThumbR', HandR, 0.022, -0.03, 0.024);

  // Legs / lower skirt anchors
  const ThighL = addBone('ThighL', Hips, 0.085, -0.06, 0);
  const ShinL = addBone('ShinL', ThighL, 0, -0.38, 0);
  const ThighR = addBone('ThighR', Hips, -0.085, -0.06, 0);
  const ShinR = addBone('ShinR', ThighR, 0, -0.38, 0);

  void JawBone;
  void ShinL;
  void ShinR;

  const skeleton = new THREE.Skeleton(bones);
  rootGroup.updateMatrixWorld(true);
  skeleton.calculateInverses();

  // --- Attach Head Sculpt, Eyes, Mouth Interior, Hair & Accessories to Head Bone ---
  const faceMesh = createSculptedFaceMesh();
  Head.add(faceMesh);

  // Oral cavity & pearl-white teeth inside head behind parted lips so jawOpen reveals real teeth
  const oralCavity = new THREE.Mesh(
    new THREE.SphereGeometry(0.026, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0x3b131c, roughness: 0.75 })
  );
  oralCavity.name = 'OralCavity';
  oralCavity.scale.set(1.1, 0.72, 0.65);
  oralCavity.position.set(0, 0.069, 0.072);
  Head.add(oralCavity);

  const upperTeeth = new THREE.Mesh(
    new THREE.BoxGeometry(0.032, 0.008, 0.014),
    new THREE.MeshStandardMaterial({ color: 0xf7f7fb, roughness: 0.25 })
  );
  upperTeeth.name = 'UpperTeeth';
  upperTeeth.position.set(0, 0.073, 0.084);
  Head.add(upperTeeth);

  const eyeMeshL = createEyeMesh('L');
  const eyeMeshR = createEyeMesh('R');
  EyeL.add(eyeMeshL);
  EyeR.add(eyeMeshR);

  // Subtle sculpted outer ears + sapphire drop earrings
  const earMat = new THREE.MeshPhysicalMaterial({ color: 0xf0bfa9, roughness: 0.5 });
  const earringMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.35,
    metalness: 0.7,
    roughness: 0.15,
    clearcoat: 1,
  });
  for (const sign of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.02, 14, 12), earMat);
    ear.scale.set(0.5, 1.1, 0.75);
    ear.position.set(sign * 0.103, 0.122, -0.006);
    Head.add(ear);

    const drop = new THREE.Mesh(new THREE.OctahedronGeometry(0.011, 1), earringMat);
    drop.scale.set(0.75, 1.35, 0.75);
    drop.position.set(sign * 0.107, 0.092, -0.004);
    Head.add(drop);
  }

  // Wavy dark-brown half-up hair + cascading curls + sapphire floral clip
  const hairMat = new THREE.MeshPhysicalMaterial({
    color: 0x3a2218,
    roughness: 0.42,
    metalness: 0.08,
    sheen: 0.55,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(0x7c4e36),
  });
  const hairGroup = new THREE.Group();
  hairGroup.name = 'HairSculptGroup';

  // Main crown cap
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.124, 22, 16), hairMat);
  hairCap.scale.set(0.95, 1.03, 1.01);
  hairCap.position.set(0, 0.148, -0.014);
  hairGroup.add(hairCap);

  // Soft parted front bangs framing forehead & sweeping gracefully along temples
  const bangCurves = [
    [
      new THREE.Vector3(0.008, 0.242, 0.075),
      new THREE.Vector3(-0.056, 0.208, 0.095),
      new THREE.Vector3(-0.092, 0.125, 0.068),
      new THREE.Vector3(-0.09, 0.015, 0.032),
    ],
    [
      new THREE.Vector3(-0.008, 0.242, 0.075),
      new THREE.Vector3(0.056, 0.208, 0.095),
      new THREE.Vector3(0.092, 0.125, 0.068),
      new THREE.Vector3(0.09, 0.015, 0.032),
    ],
    // Cascading shoulder waves framing silhouette
    [
      new THREE.Vector3(-0.064, 0.19, -0.048),
      new THREE.Vector3(-0.108, 0.075, -0.068),
      new THREE.Vector3(-0.118, -0.065, -0.04),
    ],
    [
      new THREE.Vector3(0.064, 0.19, -0.048),
      new THREE.Vector3(0.108, 0.075, -0.068),
      new THREE.Vector3(0.118, -0.065, -0.04),
    ],
    [
      new THREE.Vector3(0, 0.2, -0.082),
      new THREE.Vector3(0.015, 0.075, -0.1),
      new THREE.Vector3(0, -0.07, -0.08),
    ],
  ];
  bangCurves.forEach((pts, idx) => {
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 14, idx < 2 ? 0.027 : 0.038, 10, false),
      hairMat
    );
    tube.castShadow = true;
    hairGroup.add(tube);
  });

  // Top half-up bun & sapphire floral clip attached under HairCrown
  const topBun = new THREE.Mesh(new THREE.SphereGeometry(0.046, 16, 12), hairMat);
  topBun.scale.set(1.08, 0.88, 1.0);
  topBun.position.set(0, 0.044, -0.035);
  HairCrown.add(topBun);

  const clipGroup = new THREE.Group();
  clipGroup.position.set(0.082, 0.188, 0.056);
  const clipGemMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.45,
    metalness: 0.65,
    roughness: 0.16,
  });
  for (let p = 0; p < 5; p += 1) {
    const angle = (p / 5) * Math.PI * 2;
    const petal = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), clipGemMat);
    petal.scale.set(1.2, 0.75, 0.5);
    petal.position.set(Math.cos(angle) * 0.013, Math.sin(angle) * 0.013, 0);
    clipGroup.add(petal);
  }
  hairGroup.add(clipGroup);
  Head.add(hairGroup);

  // Subtle futuristic AI tutor headset ear-cup glow rings (matching studio aesthetic without covering face)
  const hpShellMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f7fb,
    roughness: 0.24,
    metalness: 0.3,
    clearcoat: 0.8,
  });
  const hpGlowMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.4,
    roughness: 0.2,
    metalness: 0.4,
  });
  const hpBand = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.01, 12, 32, Math.PI), hpShellMat);
  hpBand.position.set(0, 0.135, -0.005);
  hpBand.name = 'HeadsetBand';
  Head.add(hpBand);

  const hpRingL = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0045, 10, 24), hpGlowMat);
  hpRingL.rotation.y = Math.PI / 2;
  hpRingL.position.set(0.115, 0.126, -0.005);
  hpRingL.name = 'HeadphoneLedL';
  Head.add(hpRingL);

  const hpRingR = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0045, 10, 24), hpGlowMat);
  hpRingR.rotation.y = Math.PI / 2;
  hpRingR.position.set(-0.115, 0.126, -0.005);
  hpRingR.name = 'HeadphoneLedR';
  Head.add(hpRingR);

  // --- Build Articulated Female Robotic Dress / Tutor Body SkinnedMesh ---
  const bIdx = (name: string) => boneIndexMap.get(name)!;
  const PEARL = 0xf4f7fc;
  const COBALT = 0x162447;
  const SLATE_JOINT = 0x24344d;
  const SKIN = 0xefb497;
  const GOLD_TRIM = 0x93c5fd;

  const parts: SkinnedPartSpec[] = [
    // Neck & collar
    {
      geometry: makeTransformedCapsule(0.042, 0.08, 0, 1.44, 0),
      boneIndex: bIdx('Neck'),
      secondaryBoneIndex: bIdx('Head'),
      secondaryWeight: 0.35,
      color: SKIN,
    },
    {
      geometry: makeTransformedCapsule(0.056, 0.03, 0, 1.4, 0),
      boneIndex: bIdx('Chest'),
      color: COBALT,
    },
    // Slim sculpted upper chest bodice (pearl white)
    {
      geometry: makeTransformedSphere(0.155, 1.05, 0.92, 0.72, 0, 1.29, 0.01),
      boneIndex: bIdx('Chest'),
      secondaryBoneIndex: bIdx('Spine'),
      secondaryWeight: 0.2,
      color: PEARL,
    },
    // Shoulder trim collar
    {
      geometry: makeTransformedSphere(0.142, 1.24, 0.28, 0.76, 0, 1.36, 0),
      boneIndex: bIdx('Chest'),
      color: GOLD_TRIM,
    },
    // Slim waist core (cobalt cyber undersuit)
    {
      geometry: makeTransformedCapsule(0.098, 0.13, 0, 1.13, 0),
      boneIndex: bIdx('Spine'),
      secondaryBoneIndex: bIdx('Hips'),
      secondaryWeight: 0.35,
      color: COBALT,
    },
    // Sculpted futuristic A-line tutor skirt/tunic flare over hips
    {
      geometry: makeTransformedSphere(0.185, 0.98, 1.18, 0.84, 0, 0.87, 0),
      boneIndex: bIdx('Hips'),
      secondaryBoneIndex: bIdx('Spine'),
      secondaryWeight: 0.15,
      color: PEARL,
    },
    // Waist belt accent
    {
      geometry: makeTransformedCapsule(0.115, 0.02, 0, 1.01, 0),
      boneIndex: bIdx('Hips'),
      color: COBALT,
    },

    // --- Left Arm (+X) ---
    {
      geometry: makeTransformedSphere(0.055, 1.05, 0.95, 0.95, 0.185, 1.35, 0),
      boneIndex: bIdx('ClavicleL'),
      secondaryBoneIndex: bIdx('UpperArmL'),
      secondaryWeight: 0.4,
      color: PEARL,
    },
    {
      geometry: makeTransformedCapsule(0.044, 0.19, 0.195, 1.21, 0.008),
      boneIndex: bIdx('UpperArmL'),
      color: PEARL,
    },
    {
      geometry: makeTransformedSphere(0.04, 1, 1, 1, 0.2, 1.09, 0.012),
      boneIndex: bIdx('UpperArmL'),
      secondaryBoneIndex: bIdx('ForearmL'),
      secondaryWeight: 0.5,
      color: SLATE_JOINT,
    },
    {
      geometry: makeTransformedCapsule(0.038, 0.18, 0.2, 0.97, 0.018),
      boneIndex: bIdx('ForearmL'),
      color: PEARL,
    },
    {
      geometry: makeTransformedSphere(0.036, 0.95, 1.15, 0.65, 0.2, 0.84, 0.022),
      boneIndex: bIdx('HandL'),
      color: PEARL,
    },
    {
      geometry: makeTransformedCapsule(0.01, 0.042, 0.214, 0.785, 0.032),
      boneIndex: bIdx('IndexL'),
      color: SLATE_JOINT,
    },
    {
      geometry: makeTransformedCapsule(0.01, 0.046, 0.2, 0.78, 0.024),
      boneIndex: bIdx('MidL'),
      color: SLATE_JOINT,
    },
    {
      geometry: makeTransformedCapsule(0.011, 0.034, 0.176, 0.81, 0.038, 0, 0, -0.45),
      boneIndex: bIdx('ThumbL'),
      color: SLATE_JOINT,
    },

    // --- Right Arm (-X) ---
    {
      geometry: makeTransformedSphere(0.055, 1.05, 0.95, 0.95, -0.185, 1.35, 0),
      boneIndex: bIdx('ClavicleR'),
      secondaryBoneIndex: bIdx('UpperArmR'),
      secondaryWeight: 0.4,
      color: PEARL,
    },
    {
      geometry: makeTransformedCapsule(0.044, 0.19, -0.195, 1.21, 0.008),
      boneIndex: bIdx('UpperArmR'),
      color: PEARL,
    },
    {
      geometry: makeTransformedSphere(0.04, 1, 1, 1, -0.2, 1.09, 0.012),
      boneIndex: bIdx('UpperArmR'),
      secondaryBoneIndex: bIdx('ForearmR'),
      secondaryWeight: 0.5,
      color: SLATE_JOINT,
    },
    {
      geometry: makeTransformedCapsule(0.038, 0.18, -0.2, 0.97, 0.018),
      boneIndex: bIdx('ForearmR'),
      color: PEARL,
    },
    {
      geometry: makeTransformedSphere(0.036, 0.95, 1.15, 0.65, -0.2, 0.84, 0.022),
      boneIndex: bIdx('HandR'),
      color: PEARL,
    },
    {
      geometry: makeTransformedCapsule(0.01, 0.042, -0.214, 0.785, 0.032),
      boneIndex: bIdx('IndexR'),
      color: SLATE_JOINT,
    },
    {
      geometry: makeTransformedCapsule(0.01, 0.046, -0.2, 0.78, 0.024),
      boneIndex: bIdx('MidR'),
      color: SLATE_JOINT,
    },
    {
      geometry: makeTransformedCapsule(0.011, 0.034, -0.176, 0.81, 0.038, 0, 0, 0.45),
      boneIndex: bIdx('ThumbR'),
      color: SLATE_JOINT,
    },

    // --- Grounded Lower Legs & Boots (anchored flush at Y = 0) ---
    {
      geometry: makeTransformedCapsule(0.056, 0.28, 0.085, 0.62, 0),
      boneIndex: bIdx('ThighL'),
      color: SLATE_JOINT,
    },
    {
      geometry: makeTransformedCapsule(0.05, 0.32, 0.085, 0.24, 0),
      boneIndex: bIdx('ShinL'),
      color: PEARL,
    },
    {
      geometry: makeTransformedSphere(0.062, 0.95, 0.55, 1.5, 0.085, 0.034, 0.035),
      boneIndex: bIdx('ShinL'),
      color: PEARL,
    },
    {
      geometry: makeTransformedCapsule(0.056, 0.28, -0.085, 0.62, 0),
      boneIndex: bIdx('ThighR'),
      color: SLATE_JOINT,
    },
    {
      geometry: makeTransformedCapsule(0.05, 0.32, -0.085, 0.24, 0),
      boneIndex: bIdx('ShinR'),
      color: PEARL,
    },
    {
      geometry: makeTransformedSphere(0.062, 0.95, 0.55, 1.5, -0.085, 0.034, 0.035),
      boneIndex: bIdx('ShinR'),
      color: PEARL,
    },
  ];

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.32,
    metalness: 0.22,
    clearcoat: 0.55,
    clearcoatRoughness: 0.24,
  });

  const bodySkinnedMesh = buildUnifiedSkinnedBody(parts, skeleton, bodyMat, 'LingoBotBodyMesh');
  rootGroup.add(bodySkinnedMesh);

  // Luminous chest reactor core ring attached directly to Chest bone so it tracks chest tilts
  const chestCoreRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.042, 0.0085, 12, 32),
    hpGlowMat
  );
  chestCoreRing.name = 'ChestCoreGlow';
  chestCoreRing.position.set(0, 0.06, 0.114);
  Chest.add(chestCoreRing);

  const chestCoreInner = new THREE.Mesh(
    new THREE.CircleGeometry(0.032, 24),
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x0284c7,
      emissiveIntensity: 0.75,
      roughness: 0.2,
      metalness: 0.6,
    })
  );
  chestCoreInner.name = 'ChestCoreOrb';
  chestCoreInner.position.set(0, 0.06, 0.112);
  Chest.add(chestCoreInner);

  const outDir = path.resolve(process.cwd(), 'public', 'models');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'lingobot-female.glb');

  const exporter = new GLTFExporter();
  const glbBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      scene,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(result);
        } else {
          reject(new Error('GLTFExporter did not return binary ArrayBuffer.'));
        }
      },
      (err) => reject(err),
      { binary: true }
    );
  });

  fs.writeFileSync(outPath, Buffer.from(glbBuffer));
  console.log(
    `Generated ${outPath} (${(glbBuffer.byteLength / 1024).toFixed(2)} kB) with ${bones.length} bones and ${MORPH_NAMES.length} morph targets.`
  );
}

generateLingoBotGlb().catch((err) => {
  console.error('Failed to build lingobot-female.glb:', err);
  process.exit(1);
});
