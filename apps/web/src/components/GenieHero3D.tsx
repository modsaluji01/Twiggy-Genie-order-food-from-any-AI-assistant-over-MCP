"use client";

import React, { Component, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer } from "@react-three/drei";
import * as THREE from "three";
import { useTheme } from "./providers";

interface BoundaryState {
  hasError: boolean;
}

class CanvasErrorBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  BoundaryState
> {
  state: BoundaryState = { hasError: false };
  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function canUseWebGL(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") || canvas.getContext("webgl")),
    );
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/* Procedural Canvas Textures                                                 */
/* -------------------------------------------------------------------------- */

function createSoftGlowTexture(
  innerColor: string,
  midColor: string,
  outerColor = "rgba(0,0,0,0)",
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.28, midColor);
  grad.addColorStop(0.68, outerColor);
  grad.addColorStop(1, outerColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSmokeCloudTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);

  // Overlapping soft gaussian puffs for silky organic cloud texture
  const lobes = [
    { x: 128, y: 128, r: 108, a: 0.42 },
    { x: 96, y: 112, r: 74, a: 0.3 },
    { x: 162, y: 118, r: 72, a: 0.28 },
    { x: 122, y: 158, r: 76, a: 0.24 },
  ];
  for (const l of lobes) {
    const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
    g.addColorStop(0, `rgba(255,255,255,${l.a})`);
    g.addColorStop(0.5, `rgba(255,255,255,${l.a * 0.45})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBrushedGoldRoughnessTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#565656";
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    const lum = 68 + Math.sin(y * 0.38) * 14 + Math.cos(y * 1.1) * 8 + ((y * 29) % 11);
    const v = Math.max(46, Math.min(110, Math.round(lum)));
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, size, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createBiryaniRiceTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fae6b1";
  ctx.fillRect(0, 0, size, size);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const colors = ["#fffdf5", "#fef08a", "#f59e0b", "#ffedd5", "#eab308", "#9a3412"];
  for (let i = 0; i < 720; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const angle = rand() * Math.PI;
    const w = 7 + rand() * 9;
    const h = 2.2 + rand() * 1.8;
    const idx = i % 17 === 0 ? 5 : i % 4 === 0 ? 2 : i % 3 === 0 ? 1 : i % 2 === 0 ? 0 : 3;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = colors[idx]!;
    ctx.beginPath();
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createDosaTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, "#8f420e");
  grad.addColorStop(0.24, "#cf8224");
  grad.addColorStop(0.66, "#e8ad4a");
  grad.addColorStop(1, "#9c4d12");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 460; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 3.8;
    ctx.fillStyle =
      i % 4 === 0
        ? "rgba(105, 40, 8, 0.36)"
        : i % 3 === 0
          ? "rgba(255, 228, 158, 0.28)"
          : "rgba(146, 64, 14, 0.26)";
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.25, r * 0.72, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createTaperedTubeGeometry(
  curve: THREE.CatmullRomCurve3,
  tubularSegments: number,
  radialSegments: number,
  radiusFn: (t: number) => number,
): THREE.BufferGeometry {
  const geo = new THREE.TubeGeometry(curve, tubularSegments, 1, radialSegments, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const center = new THREE.Vector3();
  const vertex = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    const r = radiusFn(t);
    curve.getPointAt(t, center);
    const N = frames.normals[i]!;
    const B = frames.binormals[i]!;
    for (let j = 0; j <= radialSegments; j++) {
      const idx = i * (radialSegments + 1) + j;
      const v = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(v);
      const cos = -Math.cos(v);
      vertex.x = center.x + r * (cos * N.x + sin * B.x);
      vertex.y = center.y + r * (cos * N.y + sin * B.y);
      vertex.z = center.z + r * (cos * N.z + sin * B.z);
      pos.setXYZ(idx, vertex.x, vertex.y, vertex.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/* -------------------------------------------------------------------------- */
/* Sculpted Golden Genie Lamp (Aligned Spout Lip + Smooth Brass Finish)       */
/* -------------------------------------------------------------------------- */

function SculptedGenieLamp({
  isDark,
  roughnessMap,
  glowTexture,
}: {
  isDark: boolean;
  roughnessMap: THREE.CanvasTexture;
  glowTexture: THREE.CanvasTexture;
}) {
  const { bodyGeo, lidGeo, spoutGeo, spoutCollarGeo, collarPos, collarQuat, handleGeo, tipPos, tipQuat } = useMemo(() => {
    const bodyPoints = [
      new THREE.Vector2(0.001, -0.96),
      new THREE.Vector2(0.66, -0.96),
      new THREE.Vector2(0.73, -0.91),
      new THREE.Vector2(0.7, -0.83),
      new THREE.Vector2(0.56, -0.77),
      new THREE.Vector2(0.49, -0.71),
      new THREE.Vector2(0.3, -0.62),
      new THREE.Vector2(0.21, -0.5),
      new THREE.Vector2(0.26, -0.39),
      new THREE.Vector2(0.34, -0.32),
      new THREE.Vector2(0.24, -0.25),
      new THREE.Vector2(0.42, -0.15),
      new THREE.Vector2(0.75, 0.01),
      new THREE.Vector2(0.98, 0.19),
      new THREE.Vector2(1.03, 0.31),
      new THREE.Vector2(0.95, 0.47),
      new THREE.Vector2(0.76, 0.59),
      new THREE.Vector2(0.52, 0.67),
      new THREE.Vector2(0.42, 0.72),
      new THREE.Vector2(0.47, 0.78),
      new THREE.Vector2(0.57, 0.85),
      new THREE.Vector2(0.52, 0.89),
      new THREE.Vector2(0.43, 0.86),
    ];
    const body = new THREE.LatheGeometry(bodyPoints, 72);

    const lidPoints = [
      new THREE.Vector2(0.47, 0.86),
      new THREE.Vector2(0.46, 0.93),
      new THREE.Vector2(0.36, 1.05),
      new THREE.Vector2(0.2, 1.14),
      new THREE.Vector2(0.11, 1.19),
      new THREE.Vector2(0.155, 1.28),
      new THREE.Vector2(0.11, 1.38),
      new THREE.Vector2(0.045, 1.48),
      new THREE.Vector2(0.001, 1.54),
    ];
    const lid = new THREE.LatheGeometry(lidPoints, 48);

    const spoutCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.58, 0.24, 0),
      new THREE.Vector3(1.12, 0.22, 0),
      new THREE.Vector3(1.52, 0.38, 0),
      new THREE.Vector3(1.82, 0.68, 0),
      new THREE.Vector3(1.98, 0.94, 0),
    ]);
    const spout = createTaperedTubeGeometry(spoutCurve, 48, 28, (t) => {
      if (t < 0.76) return 0.28 * (1 - t * 0.62);
      const lip = (t - 0.76) / 0.24;
      return 0.148 + lip * lip * 0.048;
    });

    // Properly tangent-aligned sculpted brass collar hugging the spout exit
    const collarPos = spoutCurve.getPointAt(0.24);
    const collarTan = spoutCurve.getTangentAt(0.24).normalize();
    const collarQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), collarTan);
    const spoutCollar = new THREE.TorusGeometry(0.245, 0.032, 16, 40);

    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.56, 0.66, 0),
      new THREE.Vector3(-0.98, 0.93, 0),
      new THREE.Vector3(-1.36, 0.72, 0),
      new THREE.Vector3(-1.4, 0.32, 0),
      new THREE.Vector3(-1.12, 0.04, 0),
      new THREE.Vector3(-0.75, 0.1, 0),
    ]);
    const handle = createTaperedTubeGeometry(handleCurve, 52, 22, (t) => {
      const mid = Math.sin(t * Math.PI);
      return 0.072 + mid * 0.046;
    });

    // Align the spout mouth cap and glowing rim EXACTLY to the curve tangent
    const endPt = spoutCurve.getPointAt(1);
    const tangent = spoutCurve.getTangentAt(1).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), tangent);

    return {
      bodyGeo: body,
      lidGeo: lid,
      spoutGeo: spout,
      spoutCollarGeo: spoutCollar,
      collarPos,
      collarQuat,
      handleGeo: handle,
      tipPos: endPt,
      tipQuat: quat,
    };
  }, []);

  useEffect(() => {
    return () => {
      bodyGeo.dispose();
      lidGeo.dispose();
      spoutGeo.dispose();
      spoutCollarGeo.dispose();
      handleGeo.dispose();
    };
  }, [bodyGeo, lidGeo, spoutGeo, spoutCollarGeo, handleGeo]);

  // Satin museum brass — warm rich gold without harsh mirror rings
  const goldMat = {
    color: isDark ? "#f0b940" : "#d89c1c",
    metalness: 0.92,
    roughness: 0.28,
    roughnessMap,
    clearcoat: 0.45,
    clearcoatRoughness: 0.2,
    envMapIntensity: isDark ? 1.45 : 1.25,
  };
  const trimColor = isDark ? "#ffd25a" : "#c78610";

  return (
    <group position={[-0.22, -0.78, 0]}>
      <mesh geometry={bodyGeo} castShadow receiveShadow>
        <meshPhysicalMaterial {...goldMat} />
      </mesh>
      <mesh geometry={lidGeo} castShadow receiveShadow>
        <meshPhysicalMaterial {...goldMat} color={isDark ? "#fad064" : "#e3a726"} />
      </mesh>

      {/* Subtle engraved belly, neck, and base trim bands */}
      <mesh position={[0, 0.31, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.03, 0.022, 16, 72]} />
        <meshPhysicalMaterial color={trimColor} metalness={0.96} roughness={0.19} />
      </mesh>
      <mesh position={[0, 0.74, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.46, 0.02, 14, 52]} />
        <meshPhysicalMaterial color={trimColor} metalness={0.96} roughness={0.19} />
      </mesh>
      <mesh position={[0, -0.83, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.7, 0.022, 14, 60]} />
        <meshPhysicalMaterial color={trimColor} metalness={0.96} roughness={0.21} />
      </mesh>

      {/* Sweeping tapered spout + sculpted base collar */}
      <mesh geometry={spoutGeo} castShadow receiveShadow>
        <meshPhysicalMaterial {...goldMat} />
      </mesh>
      <mesh geometry={spoutCollarGeo} position={collarPos} quaternion={collarQuat} castShadow>
        <meshPhysicalMaterial color={trimColor} metalness={0.95} roughness={0.2} />
      </mesh>

      {/* Ornate S-scroll handle */}
      <mesh geometry={handleGeo} castShadow receiveShadow>
        <meshPhysicalMaterial {...goldMat} />
      </mesh>

      {/* Tangent-aligned glowing spout lip & recessed inner magic core */}
      <group position={tipPos} quaternion={tipQuat}>
        <mesh>
          <torusGeometry args={[0.188, 0.024, 14, 36]} />
          <meshStandardMaterial
            color="#ffe082"
            emissive="#f59e0b"
            emissiveIntensity={isDark ? 1.45 : 0.75}
            roughness={0.2}
          />
        </mesh>
        <mesh position={[0, 0, -0.015]}>
          <circleGeometry args={[0.17, 28]} />
          <meshBasicMaterial color={isDark ? "#ffd970" : "#f59e0b"} transparent opacity={isDark ? 0.92 : 0.75} />
        </mesh>
      </group>

      {/* Soft bloom halo right at the spout mouth */}
      <sprite position={[tipPos.x + 0.05, tipPos.y + 0.06, 0.06]} scale={[1.85, 1.85, 1]}>
        <spriteMaterial
          map={glowTexture}
          transparent
          opacity={isDark ? 0.68 : 0.36}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </sprite>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Silky Layered Spiral Smoke + Fine Golden Stardust                          */
/* -------------------------------------------------------------------------- */

function SpiralGenieSmoke({
  isDark,
  reducedMotion,
  cloudTex,
  sparkTex,
}: {
  isDark: boolean;
  reducedMotion: boolean;
  cloudTex: THREE.CanvasTexture;
  sparkTex: THREE.CanvasTexture;
}) {
  const cloudRef = useRef<THREE.Points | null>(null);
  const sparkRef = useRef<THREE.Points | null>(null);
  const cloudCount = 52;
  const sparkCount = 72;

  const { cloudGeo, cloudSeeds, sparkGeo, sparkSeeds } = useMemo(() => {
    const cPos = new Float32Array(cloudCount * 3);
    const cCol = new Float32Array(cloudCount * 3);
    const cSeed = new Float32Array(cloudCount * 3);
    for (let i = 0; i < cloudCount; i++) {
      cSeed[i * 3] = i / cloudCount;
      cSeed[i * 3 + 1] = ((i * 53) % 100) / 100;
      cSeed[i * 3 + 2] = ((i * 29) % 100) / 100;
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", new THREE.BufferAttribute(cPos, 3));
    cg.setAttribute("color", new THREE.BufferAttribute(cCol, 3));

    const sPos = new Float32Array(sparkCount * 3);
    const sCol = new Float32Array(sparkCount * 3);
    const sSeed = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i++) {
      sSeed[i * 3] = i / sparkCount;
      sSeed[i * 3 + 1] = ((i * 71) % 100) / 100;
      sSeed[i * 3 + 2] = ((i * 37) % 100) / 100;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
    sg.setAttribute("color", new THREE.BufferAttribute(sCol, 3));

    return { cloudGeo: cg, cloudSeeds: cSeed, sparkGeo: sg, sparkSeeds: sSeed };
  }, []);

  useEffect(() => {
    return () => {
      cloudGeo.dispose();
      sparkGeo.dispose();
    };
  }, [cloudGeo, sparkGeo]);

  const cStart = useMemo(() => new THREE.Color(isDark ? "#ffcf6e" : "#f59e0b"), [isDark]);
  const cMid = useMemo(() => new THREE.Color(isDark ? "#d8b4fe" : "#c084fc"), [isDark]);
  const cEnd = useMemo(() => new THREE.Color(isDark ? "#c6f56a" : "#fbbf24"), [isDark]);
  const tmp = useMemo(() => new THREE.Color(), []);

  useFrame((state) => {
    const t = reducedMotion ? 0.65 : state.clock.getElapsedTime();
    // Exact spout tip in scene space (lamp group offset [-0.22, -0.78, 0] + [1.98, 0.94, 0])
    const ox = 1.76;
    const oy = 0.16;

    if (cloudRef.current) {
      const pos = cloudRef.current.geometry.attributes.position as THREE.BufferAttribute;
      const col = cloudRef.current.geometry.attributes.color as THREE.BufferAttribute;
      for (let i = 0; i < cloudCount; i++) {
        const u = (cloudSeeds[i * 3]! + t * 0.05) % 1;
        const jR = cloudSeeds[i * 3 + 1]!;
        const jA = cloudSeeds[i * 3 + 2]! * Math.PI * 2;
        const turns = u * Math.PI * 2.95;
        const r = 0.08 + Math.pow(u, 0.85) * (0.98 + jR * 0.34);
        const driftX = -u * 2.35;
        pos.setXYZ(
          i,
          ox + driftX + Math.cos(turns + jA * 0.2) * r,
          oy + u * 2.45,
          Math.sin(turns + jA * 0.2) * (r * 0.58) - 0.14,
        );
        if (u < 0.45) tmp.lerpColors(cStart, cMid, u / 0.45);
        else tmp.lerpColors(cMid, cEnd, (u - 0.45) * 1.8);
        const fade = Math.sin(u * Math.PI) * (isDark ? 1.0 : 0.72);
        col.setXYZ(i, tmp.r * fade, tmp.g * fade, tmp.b * fade);
      }
      pos.needsUpdate = true;
      col.needsUpdate = true;
    }

    if (sparkRef.current) {
      const pos = sparkRef.current.geometry.attributes.position as THREE.BufferAttribute;
      const col = sparkRef.current.geometry.attributes.color as THREE.BufferAttribute;
      for (let i = 0; i < sparkCount; i++) {
        const u = (sparkSeeds[i * 3]! + t * 0.09) % 1;
        const jR = sparkSeeds[i * 3 + 1]!;
        const a0 = sparkSeeds[i * 3 + 2]! * Math.PI * 2;
        const turns = u * Math.PI * 3.1;
        const r = 0.12 + u * (0.98 + jR * 0.34);
        pos.setXYZ(
          i,
          ox - u * 2.15 + Math.cos(turns + a0) * r,
          oy + u * 2.58,
          Math.sin(turns + a0) * (r * 0.65),
        );
        const twinkle = 0.65 + Math.sin(t * 2.6 + i) * 0.35;
        const fade = Math.sin(u * Math.PI) * twinkle * (isDark ? 1.0 : 0.68);
        tmp.lerpColors(cStart, cEnd, u);
        col.setXYZ(i, tmp.r * fade, tmp.g * fade, tmp.b * fade);
      }
      pos.needsUpdate = true;
      col.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* Silky translucent volumetric spiral smoke */}
      <points ref={cloudRef} geometry={cloudGeo}>
        <pointsMaterial
          size={isDark ? 1.62 : 1.45}
          map={cloudTex}
          vertexColors
          transparent
          opacity={isDark ? 0.42 : 0.28}
          blending={isDark ? THREE.AdditiveBlending : THREE.NormalBlending}
          depthWrite={false}
          sizeAttenuation
        />
      </points>
      {/* Fine crisp golden stardust dancing inside the smoke */}
      <points ref={sparkRef} geometry={sparkGeo}>
        <pointsMaterial
          size={isDark ? 0.16 : 0.13}
          map={sparkTex}
          vertexColors
          transparent
          opacity={isDark ? 0.85 : 0.58}
          blending={isDark ? THREE.AdditiveBlending : THREE.NormalBlending}
          depthWrite={false}
          sizeAttenuation
        />
      </points>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* 3 Detailed Floating Foods: Biryani Bowl, Dosa Plate, Gulab Jamun Katori    */
/* -------------------------------------------------------------------------- */

function DetailedBiryaniBowl({ riceTex }: { riceTex: THREE.CanvasTexture }) {
  const { bowlGeo, rimGeo, riceGeo, handleGeo } = useMemo(() => {
    const bowlPts = [
      new THREE.Vector2(0.001, -0.24),
      new THREE.Vector2(0.28, -0.24),
      new THREE.Vector2(0.43, -0.14),
      new THREE.Vector2(0.49, 0.02),
      new THREE.Vector2(0.45, 0.15),
      new THREE.Vector2(0.47, 0.2),
      new THREE.Vector2(0.41, 0.19),
    ];
    // IMPORTANT: LatheGeometry points MUST run bottom-to-top so normals face OUTWARD!
    const ricePts = [
      new THREE.Vector2(0.43, 0.12),
      new THREE.Vector2(0.41, 0.21),
      new THREE.Vector2(0.32, 0.29),
      new THREE.Vector2(0.18, 0.35),
      new THREE.Vector2(0.001, 0.38),
    ];
    const hCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.45, 0.09, 0),
      new THREE.Vector3(0.55, 0.05, 0),
      new THREE.Vector3(0.53, -0.04, 0),
      new THREE.Vector3(0.43, -0.03, 0),
    ]);
    return {
      bowlGeo: new THREE.LatheGeometry(bowlPts, 44),
      rimGeo: new THREE.TorusGeometry(0.46, 0.02, 12, 44),
      riceGeo: new THREE.LatheGeometry(ricePts, 40),
      handleGeo: createTaperedTubeGeometry(hCurve, 16, 10, () => 0.024),
    };
  }, []);

  useEffect(() => {
    return () => {
      bowlGeo.dispose();
      rimGeo.dispose();
      riceGeo.dispose();
      handleGeo.dispose();
    };
  }, [bowlGeo, rimGeo, riceGeo, handleGeo]);

  return (
    <group scale={0.94} rotation={[0.48, -0.32, 0.08]}>
      <mesh geometry={bowlGeo} castShadow>
        <meshPhysicalMaterial color="#b45324" metalness={0.82} roughness={0.3} clearcoat={0.4} />
      </mesh>
      <mesh geometry={rimGeo} position={[0, 0.19, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <meshPhysicalMaterial color="#eab308" metalness={0.9} roughness={0.22} />
      </mesh>
      <mesh geometry={handleGeo}>
        <meshPhysicalMaterial color="#eab308" metalness={0.9} roughness={0.22} />
      </mesh>
      <mesh geometry={handleGeo} rotation={[0, Math.PI, 0]}>
        <meshPhysicalMaterial color="#eab308" metalness={0.9} roughness={0.22} />
      </mesh>
      {/* Bright fluffy saffron basmati rice */}
      <mesh geometry={riceGeo} castShadow>
        <meshStandardMaterial
          map={riceTex}
          color="#fff4d6"
          emissive="#b45309"
          emissiveIntensity={0.14}
          roughness={0.82}
        />
      </mesh>
      {/* Golden saffron & fried-onion garnish tufts nestled on rice mound */}
      <mesh position={[-0.14, 0.28, 0.14]} rotation={[0.4, 0.5, 0.2]} scale={[1.4, 0.5, 0.8]}>
        <sphereGeometry args={[0.045, 10, 8]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.6} />
      </mesh>
      <mesh position={[0.08, 0.31, -0.15]} rotation={[0.2, -0.7, 0.4]} scale={[1.6, 0.45, 0.7]}>
        <sphereGeometry args={[0.042, 10, 8]} />
        <meshStandardMaterial color="#92400e" roughness={0.72} />
      </mesh>
      <mesh position={[-0.02, 0.36, -0.02]} rotation={[0.1, 0.2, 0.1]} scale={[1.5, 0.4, 0.7]}>
        <sphereGeometry args={[0.04, 10, 8]} />
        <meshStandardMaterial color="#fbbf24" roughness={0.55} />
      </mesh>
      {/* Mint leaves */}
      <mesh position={[-0.05, 0.39, 0.06]} rotation={[0.35, 0.7, -0.3]} scale={[1.75, 0.35, 0.85]}>
        <sphereGeometry args={[0.06, 12, 8]} />
        <meshStandardMaterial color="#16a34a" roughness={0.58} />
      </mesh>
      <mesh position={[-0.14, 0.35, -0.04]} rotation={[0.25, -0.8, 0.3]} scale={[1.5, 0.35, 0.8]}>
        <sphereGeometry args={[0.055, 12, 8]} />
        <meshStandardMaterial color="#22c55e" roughness={0.58} />
      </mesh>
      {/* Spiced egg half */}
      <mesh position={[0.16, 0.31, 0.08]} rotation={[-0.2, 0.4, 0.25]} scale={[1.05, 0.65, 1.3]}>
        <sphereGeometry args={[0.085, 18, 12]} />
        <meshStandardMaterial color="#fffbeb" roughness={0.4} />
      </mesh>
      <mesh position={[0.16, 0.355, 0.08]} rotation={[-0.2, 0.4, 0.25]}>
        <sphereGeometry args={[0.048, 14, 10]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.35} />
      </mesh>
    </group>
  );
}

function DetailedDosaPlate({ dosaTex }: { dosaTex: THREE.CanvasTexture }) {
  const { plateGeo, dosaGeo, katoriGeo } = useMemo(() => {
    const platePts = [
      new THREE.Vector2(0.001, -0.04),
      new THREE.Vector2(0.56, -0.04),
      new THREE.Vector2(0.66, 0.03),
      new THREE.Vector2(0.68, 0.07),
      new THREE.Vector2(0.63, 0.075),
      new THREE.Vector2(0.54, 0.0),
      new THREE.Vector2(0.001, 0.0),
    ];
    const cone = new THREE.CylinderGeometry(0.03, 0.21, 1.06, 40, 1, true);
    const katoriPts = [
      new THREE.Vector2(0.001, 0.0),
      new THREE.Vector2(0.11, 0.0),
      new THREE.Vector2(0.145, 0.09),
      new THREE.Vector2(0.15, 0.12),
      new THREE.Vector2(0.132, 0.12),
      new THREE.Vector2(0.105, 0.02),
    ];
    return {
      plateGeo: new THREE.LatheGeometry(platePts, 52),
      dosaGeo: cone,
      katoriGeo: new THREE.LatheGeometry(katoriPts, 28),
    };
  }, []);

  useEffect(() => {
    return () => {
      plateGeo.dispose();
      dosaGeo.dispose();
      katoriGeo.dispose();
    };
  }, [plateGeo, dosaGeo, katoriGeo]);

  return (
    <group scale={0.86} rotation={[0.56, 0.42, -0.08]}>
      <mesh geometry={plateGeo} castShadow>
        <meshPhysicalMaterial color="#d4dce6" metalness={0.88} roughness={0.25} />
      </mesh>
      <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.53, 44]} />
        <meshStandardMaterial color="#1e7538" roughness={0.62} />
      </mesh>
      {/* Crisp masala dosa cone + golden potato filling peeking from open end */}
      <mesh geometry={dosaGeo} position={[-0.02, 0.16, -0.06]} rotation={[0.14, 0.14, Math.PI * 0.48]} castShadow>
        <meshStandardMaterial map={dosaTex} side={THREE.DoubleSide} roughness={0.72} />
      </mesh>
      <mesh position={[0.45, 0.14, -0.11]} scale={[0.9, 0.85, 0.85]}>
        <sphereGeometry args={[0.145, 18, 14]} />
        <meshStandardMaterial color="#facc15" roughness={0.78} />
      </mesh>
      {/* Coconut chutney katori */}
      <group position={[-0.25, 0.006, 0.28]}>
        <mesh geometry={katoriGeo}>
          <meshPhysicalMaterial color="#e2e8f0" metalness={0.88} roughness={0.22} />
        </mesh>
        <mesh position={[0, 0.092, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.128, 24]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.5} />
        </mesh>
      </group>
      {/* Sambar katori */}
      <group position={[0.13, 0.006, 0.3]}>
        <mesh geometry={katoriGeo}>
          <meshPhysicalMaterial color="#e2e8f0" metalness={0.88} roughness={0.22} />
        </mesh>
        <mesh position={[0, 0.092, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.128, 24]} />
          <meshPhysicalMaterial color="#c2410c" roughness={0.2} clearcoat={0.65} />
        </mesh>
      </group>
    </group>
  );
}

function DetailedGulabJamunBowl() {
  const { bowlGeo, rimGeo } = useMemo(() => {
    const pts = [
      new THREE.Vector2(0.001, -0.14),
      new THREE.Vector2(0.28, -0.14),
      new THREE.Vector2(0.43, -0.06),
      new THREE.Vector2(0.48, 0.09),
      new THREE.Vector2(0.45, 0.13),
      new THREE.Vector2(0.41, 0.08),
    ];
    return {
      bowlGeo: new THREE.LatheGeometry(pts, 44),
      rimGeo: new THREE.TorusGeometry(0.455, 0.017, 12, 44),
    };
  }, []);

  useEffect(() => {
    return () => {
      bowlGeo.dispose();
      rimGeo.dispose();
    };
  }, [bowlGeo, rimGeo]);

  const jamunPositions: Array<[number, number, number]> = [
    [-0.145, 0.115, 0.08],
    [0.145, 0.12, 0.06],
    [0.0, 0.135, -0.13],
  ];

  return (
    <group scale={0.94} rotation={[0.62, 0.24, -0.06]}>
      <mesh geometry={bowlGeo} castShadow>
        <meshPhysicalMaterial color="#eab308" metalness={0.9} roughness={0.24} clearcoat={0.4} />
      </mesh>
      <mesh geometry={rimGeo} position={[0, 0.115, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <meshPhysicalMaterial color="#fde047" metalness={0.94} roughness={0.18} />
      </mesh>
      <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.425, 40]} />
        <meshPhysicalMaterial
          color="#d97706"
          emissive="#92400e"
          emissiveIntensity={0.25}
          roughness={0.08}
          clearcoat={1.0}
          metalness={0.08}
        />
      </mesh>
      {jamunPositions.map((pos, i) => (
        <group key={i} position={pos}>
          <mesh castShadow>
            <sphereGeometry args={[0.148, 30, 26]} />
            <meshPhysicalMaterial
              color={i === 1 ? "#722f10" : "#5c220a"}
              roughness={0.14}
              clearcoat={1.0}
              clearcoatRoughness={0.08}
              metalness={0.05}
            />
          </mesh>
          <mesh position={[0.02, 0.142, 0.015]} rotation={[0.2, 0.8 + i, 0.1]} scale={[1.9, 0.36, 0.72]}>
            <sphereGeometry args={[0.028, 10, 8]} />
            <meshStandardMaterial color="#84cc16" roughness={0.45} />
          </mesh>
          <mesh position={[-0.032, 0.136, -0.02]} rotation={[0.1, -0.6 + i, 0.2]} scale={[1.45, 0.34, 0.62]}>
            <sphereGeometry args={[0.024, 10, 8]} />
            <meshStandardMaterial color="#facc15" roughness={0.42} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Scene Controller (Balanced Framing, Soft Diffused Studio Environment)      */
/* -------------------------------------------------------------------------- */

function HeroScene({
  isDark,
  reducedMotion,
}: {
  isDark: boolean;
  reducedMotion: boolean;
}) {
  const rootRef = useRef<THREE.Group | null>(null);
  const foodRefs = useRef<Array<THREE.Group | null>>([]);
  const enterProgress = useRef(reducedMotion ? 1 : 0);

  const { glowTex, cloudTex, sparkTex, goldRoughTex, riceTex, dosaTex } = useMemo(() => {
    return {
      glowTex: createSoftGlowTexture(
        isDark ? "rgba(255, 214, 102, 0.92)" : "rgba(245, 158, 11, 0.58)",
        isDark ? "rgba(198, 245, 106, 0.28)" : "rgba(217, 119, 6, 0.14)",
      ),
      cloudTex: createSmokeCloudTexture(),
      sparkTex: createSoftGlowTexture(
        "rgba(255, 255, 255, 0.98)",
        "rgba(255, 232, 165, 0.55)",
      ),
      goldRoughTex: createBrushedGoldRoughnessTexture(),
      riceTex: createBiryaniRiceTexture(),
      dosaTex: createDosaTexture(),
    };
  }, [isDark]);

  useEffect(() => {
    return () => {
      glowTex.dispose();
      cloudTex.dispose();
      sparkTex.dispose();
      goldRoughTex.dispose();
      riceTex.dispose();
      dosaTex.dispose();
    };
  }, [glowTex, cloudTex, sparkTex, goldRoughTex, riceTex, dosaTex]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.getElapsedTime();

    if (enterProgress.current < 1) {
      enterProgress.current = Math.min(1, enterProgress.current + dt * 0.92);
    }
    const ease = 1 - Math.pow(1 - enterProgress.current, 3);

    if (rootRef.current) {
      const targetRotY = state.pointer.x * 0.2;
      const targetRotX = -state.pointer.y * 0.09;
      rootRef.current.rotation.y += (targetRotY - rootRef.current.rotation.y) * Math.min(1, dt * 3.5);
      rootRef.current.rotation.x += (targetRotX - rootRef.current.rotation.x) * Math.min(1, dt * 3.5);
      const floatY = reducedMotion ? 0 : Math.sin(t * 0.9) * 0.07;
      rootRef.current.position.y = (1 - ease) * -0.55 - 0.14 + floatY;
      rootRef.current.scale.setScalar(0.86 + ease * 0.14);
    }

    const baseY = [1.46, 1.02, 2.02];
    foodRefs.current.forEach((grp, idx) => {
      if (!grp) return;
      const bob = reducedMotion ? 0 : Math.sin(t * 0.85 + idx * 2.0) * 0.075;
      grp.position.y = (baseY[idx] ?? 1.4) + bob;
      grp.rotation.z = reducedMotion ? 0 : Math.sin(t * 0.45 + idx * 1.4) * 0.03;
    });
  });

  return (
    <>
      {/* Broad diffused studio softboxes — rich satin gold with no harsh sharp rings */}
      <Environment resolution={256} frames={1}>
        <Lightformer
          form="rect"
          intensity={isDark ? 2.1 : 1.9}
          color="#fff1cf"
          position={[5, 6, 5]}
          scale={[14, 12, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={isDark ? 1.5 : 1.2}
          color="#ffdca0"
          position={[0, 8, 1]}
          scale={[16, 12, 1]}
          rotation={[Math.PI / 2, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={isDark ? 3.2 : 1.9}
          color="#a855f7"
          position={[-6, 2.5, -4]}
          scale={[11, 10, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={0.9}
          color={isDark ? "#231a30" : "#e2e8f0"}
          position={[0, -5, 0]}
          scale={[16, 16, 1]}
          rotation={[-Math.PI / 2, 0, 0]}
        />
      </Environment>

      <ambientLight intensity={isDark ? 0.4 : 0.68} color={isDark ? "#ede9fe" : "#fffaf0"} />
      <directionalLight
        position={[4.8, 5.8, 4.8]}
        intensity={isDark ? 2.8 : 2.3}
        color="#ffe2a8"
        castShadow
      />
      <pointLight
        position={[-4.2, 2.6, -2.5]}
        intensity={isDark ? 5.6 : 2.4}
        color="#a855f7"
        distance={13}
      />
      <pointLight
        position={[2.0, 2.4, 2.8]}
        intensity={isDark ? 2.2 : 1.4}
        color="#fde68a"
        distance={9}
      />

      {/* Soft ambient bloom behind lamp & smoke */}
      <sprite position={[0.05, 0.3, -1.8]} scale={[7.2, 6.2, 1]}>
        <spriteMaterial
          map={glowTex}
          transparent
          opacity={isDark ? 0.25 : 0.13}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </sprite>

      <group ref={rootRef}>
        <SculptedGenieLamp isDark={isDark} roughnessMap={goldRoughTex} glowTexture={glowTex} />
        <SpiralGenieSmoke
          isDark={isDark}
          reducedMotion={reducedMotion}
          cloudTex={cloudTex}
          sparkTex={sparkTex}
        />

        {/* Biryani Bowl (Right-Mid in smoke) */}
        <group
          ref={(el) => {
            foodRefs.current[0] = el;
          }}
          position={[0.88, 1.46, 0.26]}
        >
          <DetailedBiryaniBowl riceTex={riceTex} />
        </group>

        {/* Masala Dosa Plate (Left-Mid in smoke, clear of finial) */}
        <group
          ref={(el) => {
            foodRefs.current[1] = el;
          }}
          position={[-0.96, 1.02, 0.34]}
        >
          <DetailedDosaPlate dosaTex={dosaTex} />
        </group>

        {/* Gulab Jamun Brass Katori (Center-High framed cleanly inside viewport) */}
        <group
          ref={(el) => {
            foodRefs.current[2] = el;
          }}
          position={[-0.14, 2.02, -0.2]}
        >
          <DetailedGulabJamunBowl />
        </group>
      </group>

      <ContactShadows
        position={[-0.15, -1.9, 0]}
        opacity={isDark ? 0.62 : 0.22}
        scale={7.2}
        blur={2.8}
        far={4.2}
        color={isDark ? "#05040a" : "#52525b"}
      />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Non-WebGL Fallback                                                         */
/* -------------------------------------------------------------------------- */

function LampFallback() {
  return (
    <div
      className="relative mx-auto flex aspect-square w-full max-w-[440px] items-center justify-center"
      aria-label="Golden Twiggy Genie magic lamp illustration"
    >
      <div className="animate-hero-float relative flex h-64 w-64 items-center justify-center rounded-full bg-[radial-gradient(circle,rgba(245,190,66,0.28),rgba(168,85,247,0.12)_55%,transparent_75%)]">
        <svg viewBox="0 0 220 160" className="h-44 w-56 drop-shadow-[0_18px_28px_rgba(0,0,0,0.5)]" aria-hidden="true">
          <defs>
            <linearGradient id="goldLampGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fde68a" />
              <stop offset="45%" stopColor="#e6a622" />
              <stop offset="100%" stopColor="#92400e" />
            </linearGradient>
          </defs>
          <path
            d="M44 76 C22 60 12 86 30 100 C40 108 56 106 66 96 C82 114 134 114 152 94 C166 78 184 62 198 44 C188 42 178 48 164 62 C152 72 138 66 124 62 C104 56 76 58 64 70 C58 66 50 68 44 76 Z"
            fill="url(#goldLampGrad)"
          />
          <ellipse cx="102" cy="126" rx="34" ry="8" fill="#b45309" />
          <path d="M92 56 C92 42 112 42 112 56 Z" fill="#f59e0b" />
          <circle cx="102" cy="37" r="6" fill="#fde047" />
          <path d="M196 42 C188 26 206 16 192 4" stroke="#e9d5ff" strokeWidth="3.5" fill="none" strokeLinecap="round" opacity="0.7" />
        </svg>
      </div>
    </div>
  );
}

export function GenieHero3D() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [webglOk, setWebglOk] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    setWebglOk(canUseWebGL());
    const rmq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(rmq.matches);
    const onRmChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    rmq.addEventListener("change", onRmChange);

    const mq = window.matchMedia("(max-width: 767px)");
    setIsMobile(mq.matches);
    const onMobChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", onMobChange);

    return () => {
      rmq.removeEventListener("change", onRmChange);
      mq.removeEventListener("change", onMobChange);
    };
  }, []);

  return (
    <div
      className="relative mx-auto aspect-square w-full max-w-[560px] sm:aspect-[1/0.98]"
      aria-label="Interactive 3D golden Genie lamp with glowing spiral smoke, biryani bowl, dosa, and gulab jamun"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-4 rounded-full blur-3xl"
        style={{
          background: isDark
            ? "radial-gradient(56% 52% at 54% 58%, rgba(245,158,11,0.22), rgba(168,85,247,0.16) 52%, transparent 78%)"
            : "radial-gradient(56% 52% at 54% 58%, rgba(245,158,11,0.16), rgba(168,85,247,0.10) 52%, transparent 78%)",
        }}
      />

      {webglOk ? (
        <CanvasErrorBoundary fallback={<LampFallback />}>
          <Canvas
            shadows
            dpr={isMobile ? [1, 1.25] : [1, 1.85]}
            camera={{ position: [0.02, 0.78, 7.65], fov: 36 }}
            gl={{
              antialias: true,
              alpha: true,
              powerPreference: "high-performance",
              toneMapping: THREE.ACESFilmicToneMapping,
              toneMappingExposure: isDark ? 1.12 : 1.0,
            }}
            className="h-full w-full"
          >
            <HeroScene isDark={isDark} reducedMotion={reducedMotion} />
          </Canvas>
        </CanvasErrorBoundary>
      ) : (
        <LampFallback />
      )}
    </div>
  );
}
