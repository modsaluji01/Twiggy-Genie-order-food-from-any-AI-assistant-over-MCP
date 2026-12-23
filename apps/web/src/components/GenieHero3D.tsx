"use client";

import React, { Component, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Float } from "@react-three/drei";
import { Flame, ShieldCheck, Sparkles, Star } from "lucide-react";
import * as THREE from "three";
import { useTheme } from "./providers";
import { FloatingBadge } from "./MotionPrimitives";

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
/* Procedural Low-Poly Genie Lamp (Lathe body + Curved Spout + Ornate Handle) */
/* -------------------------------------------------------------------------- */

function GenieLamp({ accentColor, isDark }: { accentColor: string; isDark: boolean }) {
  const { bodyGeo, spoutGeo, handleGeo } = useMemo(() => {
    // Classic genie lamp pedestal + bulbous belly + neck silhouette
    const profile = [
      new THREE.Vector2(0.0, -0.78),
      new THREE.Vector2(0.54, -0.78),
      new THREE.Vector2(0.58, -0.7),
      new THREE.Vector2(0.42, -0.6),
      new THREE.Vector2(0.18, -0.45),
      new THREE.Vector2(0.24, -0.28),
      new THREE.Vector2(0.68, -0.1),
      new THREE.Vector2(0.84, 0.14),
      new THREE.Vector2(0.76, 0.36),
      new THREE.Vector2(0.52, 0.48),
      new THREE.Vector2(0.4, 0.52),
      new THREE.Vector2(0.48, 0.62),
      new THREE.Vector2(0.36, 0.64),
    ];
    const body = new THREE.LatheGeometry(profile, 24);

    // Graceful sweeping spout pointing toward +X
    const spoutCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.68, 0.16, 0),
      new THREE.Vector3(1.12, 0.24, 0),
      new THREE.Vector3(1.48, 0.48, 0),
      new THREE.Vector3(1.68, 0.72, 0),
    ]);
    const spout = new THREE.TubeGeometry(spoutCurve, 18, 0.115, 10, false);

    // Ornate curved handle sweeping off -X
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.62, 0.34, 0),
      new THREE.Vector3(-1.08, 0.56, 0),
      new THREE.Vector3(-1.26, 0.22, 0),
      new THREE.Vector3(-1.02, -0.18, 0),
      new THREE.Vector3(-0.56, -0.12, 0),
    ]);
    const handle = new THREE.TubeGeometry(handleCurve, 20, 0.068, 8, false);

    return { bodyGeo: body, spoutGeo: spout, handleGeo: handle };
  }, []);

  useEffect(() => {
    return () => {
      bodyGeo.dispose();
      spoutGeo.dispose();
      handleGeo.dispose();
    };
  }, [bodyGeo, spoutGeo, handleGeo]);

  const brassColor = isDark ? "#f0b429" : "#c68b0d";
  const brassEmissive = isDark ? "#b45309" : "#78350f";

  return (
    <group position={[-0.1, -0.25, 0]}>
      {/* Main brass body */}
      <mesh geometry={bodyGeo} castShadow receiveShadow>
        <meshStandardMaterial
          color={brassColor}
          emissive={brassEmissive}
          emissiveIntensity={isDark ? 0.25 : 0.12}
          metalness={0.82}
          roughness={0.24}
          flatShading
        />
      </mesh>

      {/* Curved spout */}
      <mesh geometry={spoutGeo} castShadow>
        <meshStandardMaterial
          color={brassColor}
          emissive={brassEmissive}
          emissiveIntensity={isDark ? 0.22 : 0.1}
          metalness={0.84}
          roughness={0.22}
          flatShading
        />
      </mesh>

      {/* Glowing spout aperture ring */}
      <mesh position={[1.69, 0.73, 0]} rotation={[0.45, 0, -0.82]}>
        <torusGeometry args={[0.13, 0.03, 10, 20]} />
        <meshStandardMaterial
          color={accentColor}
          emissive={accentColor}
          emissiveIntensity={isDark ? 1.5 : 0.9}
          roughness={0.2}
        />
      </mesh>
      <mesh position={[1.7, 0.74, 0]}>
        <sphereGeometry args={[0.09, 12, 12]} />
        <meshBasicMaterial color={accentColor} transparent opacity={0.85} />
      </mesh>

      {/* Handle */}
      <mesh geometry={handleGeo} castShadow>
        <meshStandardMaterial
          color={brassColor}
          emissive={brassEmissive}
          emissiveIntensity={isDark ? 0.18 : 0.08}
          metalness={0.8}
          roughness={0.26}
          flatShading
        />
      </mesh>

      {/* Domed lid + pointed finial */}
      <mesh position={[0, 0.64, 0]}>
        <sphereGeometry args={[0.37, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
        <meshStandardMaterial
          color={isDark ? "#fcd34d" : "#d97706"}
          metalness={0.85}
          roughness={0.2}
          flatShading
        />
      </mesh>
      <mesh position={[0, 1.06, 0]}>
        <coneGeometry args={[0.1, 0.24, 8]} />
        <meshStandardMaterial
          color={accentColor}
          emissive={accentColor}
          emissiveIntensity={isDark ? 1.1 : 0.55}
          roughness={0.18}
          metalness={0.4}
        />
      </mesh>

      {/* Glowing magic waist band */}
      <mesh position={[0, 0.14, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.84, 0.036, 10, 28]} />
        <meshStandardMaterial
          color={accentColor}
          emissive={accentColor}
          emissiveIntensity={isDark ? 1.1 : 0.65}
          roughness={0.18}
        />
      </mesh>

      {/* Subtle magic pedestal ring under base */}
      <mesh position={[0, -0.78, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.72, 0.02, 8, 36]} />
        <meshStandardMaterial
          color={accentColor}
          emissive={accentColor}
          emissiveIntensity={isDark ? 0.9 : 0.5}
          transparent
          opacity={0.75}
        />
      </mesh>
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Animated Magic Smoke Plume Emerging from the Lamp Spout                    */
/* -------------------------------------------------------------------------- */

function GenieSmoke({
  accentColor,
  isDark,
  reducedMotion,
}: {
  accentColor: string;
  isDark: boolean;
  reducedMotion: boolean;
}) {
  const puffRefs = useRef<Array<THREE.Mesh | null>>([]);
  const puffCount = 9;

  useFrame((state) => {
    const t = state.clock.getElapsedTime() * (reducedMotion ? 0.15 : 0.58);
    for (let i = 0; i < puffCount; i++) {
      const mesh = puffRefs.current[i];
      if (!mesh) continue;
      const phase = (t + i / puffCount) % 1;
      const x = 1.62 + Math.sin(phase * Math.PI * 2.2 + i * 0.4) * (0.28 + phase * 0.35) - phase * 1.15;
      const y = 0.52 + phase * 2.25;
      const z = Math.cos(phase * Math.PI * 1.8 + i) * (0.14 + phase * 0.25);
      mesh.position.set(x, y, z);
      const scale = 0.18 + phase * 0.52;
      mesh.scale.setScalar(scale);
      mesh.rotation.y = t + i;
      mesh.rotation.x = t * 0.6 + i * 0.3;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = Math.sin(phase * Math.PI) * (isDark ? 0.42 : 0.32);
    }
  });

  return (
    <group>
      {Array.from({ length: puffCount }).map((_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            puffRefs.current[i] = el;
          }}
        >
          <icosahedronGeometry args={[0.55, 1]} />
          <meshStandardMaterial
            color={i % 2 === 0 ? accentColor : isDark ? "#e2e8f0" : "#64748b"}
            emissive={i % 2 === 0 ? accentColor : "#000000"}
            emissiveIntensity={i % 2 === 0 ? (isDark ? 0.55 : 0.25) : 0}
            transparent
            opacity={0.3}
            roughness={0.85}
            flatShading
          />
        </mesh>
      ))}
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/* Low-Poly Floating Food Items Built Purely from Three.js Geometry           */
/* -------------------------------------------------------------------------- */

function LowPolyBurger() {
  return (
    <group scale={0.62}>
      <mesh position={[0, -0.18, 0]}>
        <cylinderGeometry args={[0.42, 0.38, 0.14, 12]} />
        <meshStandardMaterial color="#e6a149" roughness={0.65} flatShading />
      </mesh>
      <mesh position={[0, -0.05, 0]}>
        <cylinderGeometry args={[0.43, 0.43, 0.12, 12]} />
        <meshStandardMaterial color="#6b3410" roughness={0.8} flatShading />
      </mesh>
      <mesh position={[0, 0.04, 0]} rotation={[0, 0.4, 0]}>
        <boxGeometry args={[0.66, 0.05, 0.66]} />
        <meshStandardMaterial color="#facc15" roughness={0.5} flatShading />
      </mesh>
      <mesh position={[0, 0.1, 0]}>
        <cylinderGeometry args={[0.45, 0.41, 0.06, 10]} />
        <meshStandardMaterial color="#4ade80" roughness={0.7} flatShading />
      </mesh>
      <mesh position={[0, 0.14, 0]}>
        <sphereGeometry args={[0.42, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
        <meshStandardMaterial color="#d9892b" roughness={0.6} flatShading />
      </mesh>
    </group>
  );
}

function LowPolyPizzaSlice() {
  return (
    <group scale={0.68} rotation={[0.45, 0, -0.25]}>
      {/* Triangular wedge slice */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.48, 0.48, 0.08, 3]} />
        <meshStandardMaterial color="#fbbf24" roughness={0.55} flatShading />
      </mesh>
      {/* Crust edge */}
      <mesh position={[0, -0.24, 0.02]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.07, 0.07, 0.78, 8]} />
        <meshStandardMaterial color="#d97706" roughness={0.7} flatShading />
      </mesh>
      {/* Pepperoni dots */}
      <mesh position={[0, 0.06, 0.05]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.075, 0.075, 0.03, 8]} />
        <meshStandardMaterial color="#dc2626" roughness={0.5} flatShading />
      </mesh>
      <mesh position={[-0.14, -0.1, 0.05]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.065, 0.065, 0.03, 8]} />
        <meshStandardMaterial color="#dc2626" roughness={0.5} flatShading />
      </mesh>
      <mesh position={[0.14, -0.1, 0.05]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.065, 0.065, 0.03, 8]} />
        <meshStandardMaterial color="#dc2626" roughness={0.5} flatShading />
      </mesh>
    </group>
  );
}

function LowPolySamosa() {
  return (
    <group scale={0.58} rotation={[0.15, 0.6, 0.25]}>
      <mesh>
        <coneGeometry args={[0.45, 0.62, 3]} />
        <meshStandardMaterial color="#d97706" roughness={0.72} flatShading />
      </mesh>
    </group>
  );
}

function LowPolyDonut() {
  return (
    <group scale={0.62} rotation={[0.7, 0.2, 0]}>
      <mesh>
        <torusGeometry args={[0.3, 0.13, 10, 18]} />
        <meshStandardMaterial color="#e09f5a" roughness={0.65} flatShading />
      </mesh>
      <mesh position={[0, 0, 0.04]}>
        <torusGeometry args={[0.3, 0.125, 10, 18]} />
        <meshStandardMaterial color="#fb7185" roughness={0.35} flatShading />
      </mesh>
    </group>
  );
}

function LowPolyBiryaniBowl() {
  return (
    <group scale={0.62}>
      <mesh position={[0, -0.1, 0]}>
        <cylinderGeometry args={[0.42, 0.24, 0.34, 12]} />
        <meshStandardMaterial color="#9a3412" roughness={0.55} flatShading />
      </mesh>
      <mesh position={[0, 0.09, 0]}>
        <sphereGeometry args={[0.39, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.45]} />
        <meshStandardMaterial color="#fde68a" roughness={0.8} flatShading />
      </mesh>
      <mesh position={[0.08, 0.28, 0]}>
        <dodecahedronGeometry args={[0.08, 0]} />
        <meshStandardMaterial color="#16a34a" roughness={0.6} flatShading />
      </mesh>
    </group>
  );
}

function OrbitingFoods({ reducedMotion }: { reducedMotion: boolean }) {
  const orbitRef = useRef<THREE.Group | null>(null);
  const itemRefs = useRef<Array<THREE.Group | null>>([]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.getElapsedTime();
    if (orbitRef.current) {
      orbitRef.current.rotation.y += dt * (reducedMotion ? 0.06 : 0.34);
    }
    itemRefs.current.forEach((grp, i) => {
      if (!grp) return;
      grp.rotation.y += dt * (reducedMotion ? 0.1 : 0.75);
      grp.position.y = Math.sin(t * (reducedMotion ? 0.4 : 1.6) + i * 1.25) * 0.22 + (i % 2 === 0 ? 0.55 : -0.15);
    });
  });

  const entries: Array<{ angle: number; radius: number; node: React.ReactNode }> = [
    { angle: 0, radius: 2.05, node: <LowPolyBurger /> },
    { angle: (Math.PI * 2) / 5, radius: 2.15, node: <LowPolyPizzaSlice /> },
    { angle: (Math.PI * 4) / 5, radius: 2.0, node: <LowPolySamosa /> },
    { angle: (Math.PI * 6) / 5, radius: 2.12, node: <LowPolyDonut /> },
    { angle: (Math.PI * 8) / 5, radius: 2.05, node: <LowPolyBiryaniBowl /> },
  ];

  return (
    <group ref={orbitRef}>
      {entries.map((item, i) => (
        <group
          key={i}
          position={[Math.cos(item.angle) * item.radius, 0.2, Math.sin(item.angle) * item.radius]}
          ref={(el) => {
            itemRefs.current[i] = el;
          }}
        >
          {item.node}
        </group>
      ))}
    </group>
  );
}

function GenieLampScene({
  isDark,
  reducedMotion,
}: {
  isDark: boolean;
  reducedMotion: boolean;
}) {
  const rootRef = useRef<THREE.Group | null>(null);
  const accentColor = isDark ? "#c6f56a" : "#5f8900";

  useFrame((state, delta) => {
    if (!rootRef.current) return;
    const dt = Math.min(delta, 0.05);
    const t = state.clock.getElapsedTime();
    const targetY = state.pointer.x * 0.45 + Math.sin(t * (reducedMotion ? 0.1 : 0.35)) * 0.28;
    const targetX = -state.pointer.y * 0.18;
    rootRef.current.rotation.y += (targetY - rootRef.current.rotation.y) * Math.min(1, dt * 4);
    rootRef.current.rotation.x += (targetX - rootRef.current.rotation.x) * Math.min(1, dt * 4);
  });

  return (
    <>
      <ambientLight intensity={isDark ? 0.72 : 1.05} color={isDark ? "#dbeafe" : "#fffbeb"} />
      <directionalLight position={[4.5, 6.5, 4.5]} intensity={isDark ? 2.1 : 2.4} color="#ffffff" />
      <pointLight position={[-3.2, 2.2, 2.5]} intensity={isDark ? 2.8 : 1.8} color={accentColor} distance={10} />
      <pointLight position={[3.0, 1.5, 2.8]} intensity={isDark ? 2.6 : 1.6} color="#f59e0b" distance={9} />

      <Float
        speed={reducedMotion ? 0.3 : 1.9}
        rotationIntensity={reducedMotion ? 0.02 : 0.14}
        floatIntensity={reducedMotion ? 0.06 : 0.38}
      >
        <group ref={rootRef} scale={0.96}>
          <GenieLamp accentColor={accentColor} isDark={isDark} />
          <GenieSmoke accentColor={accentColor} isDark={isDark} reducedMotion={reducedMotion} />
          <OrbitingFoods reducedMotion={reducedMotion} />
        </group>
      </Float>

      <ContactShadows
        position={[0, -1.25, 0]}
        opacity={isDark ? 0.55 : 0.3}
        scale={7.2}
        blur={2.4}
        far={4}
        color={isDark ? "#05080d" : "#334155"}
      />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Non-WebGL / Reduced-Motion Accessible Fallback (Zero Three.js Required)    */
/* -------------------------------------------------------------------------- */

function LampFallback() {
  return (
    <div
      className="relative mx-auto flex aspect-square w-full max-w-[380px] items-center justify-center"
      aria-label="Glowing Twiggy Genie magic lamp illustration"
    >
      <div className="orbit-ring-spin absolute inset-6 rounded-full border border-dashed border-lime-accent/40" />
      <div className="animate-hero-float relative flex h-44 w-44 items-center justify-center rounded-full border border-lime-accent/40 bg-lime-soft shadow-[0_24px_60px_rgba(198,245,106,0.22)]">
        <svg viewBox="0 0 120 90" className="h-28 w-36" aria-hidden="true">
          <path
            d="M32 58 C24 58 20 44 28 36 C32 32 38 35 40 42 C46 38 56 36 66 40 C78 44 88 30 98 22 C94 34 86 48 74 58 C68 64 40 64 32 58 Z"
            fill="#f0b429"
            stroke="#c6f56a"
            strokeWidth="2.5"
          />
          <ellipse cx="52" cy="70" rx="22" ry="6" fill="#d97706" />
          <path d="M52 24 C50 14 62 12 60 4" stroke="#c6f56a" strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.8" />
          <circle cx="99" cy="21" r="4" fill="#c6f56a" />
        </svg>
      </div>
    </div>
  );
}

/**
 * Lazy-loaded React Three Fiber 3D hero for the landing page ONLY:
 * glowing procedural brass genie lamp, animated magic smoke, and orbiting low-poly food.
 * Supports light & dark modes, mobile DPR scaling, reduced motion, and non-WebGL fallback.
 */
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
      className="relative mx-auto aspect-square w-full max-w-[460px]"
      aria-label="Interactive 3D glowing Genie lamp with orbiting low-poly food"
    >
      <div
        className="animate-pulse-aura pointer-events-none absolute inset-4 rounded-full blur-2xl"
        style={{
          background: isDark
            ? "radial-gradient(circle, rgba(198,245,106,0.22), rgba(245,158,11,0.12) 44%, transparent 72%)"
            : "radial-gradient(circle, rgba(116,166,0,0.16), rgba(217,119,6,0.10) 44%, transparent 72%)",
        }}
        aria-hidden="true"
      />

      {webglOk ? (
        <CanvasErrorBoundary fallback={<LampFallback />}>
          <Canvas
            dpr={isMobile ? [1, 1.25] : [1, 1.75]}
            camera={{ position: [0, 1.15, 5.4], fov: 39 }}
            gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
            className="h-full w-full"
          >
            <GenieLampScene isDark={isDark} reducedMotion={reducedMotion} />
          </Canvas>
        </CanvasErrorBoundary>
      ) : (
        <LampFallback />
      )}

      {/* Floating glassmorphic capability badges */}
      <FloatingBadge
        duration={4.8}
        distance={7}
        className="glass-panel pointer-events-none absolute left-0 top-6 hidden items-center gap-2 rounded-full px-3.5 py-2 text-[11px] font-medium shadow-xl sm:flex"
      >
        <ShieldCheck className="h-3.5 w-3.5 text-lime-accent" />
        <span>TrustShield Verified</span>
      </FloatingBadge>

      <FloatingBadge
        duration={5.4}
        distance={9}
        delay={0.8}
        className="glass-panel pointer-events-none absolute right-0 top-10 hidden items-center gap-2 rounded-full px-3.5 py-2 text-[11px] font-medium shadow-xl sm:flex"
      >
        <Star className="h-3.5 w-3.5 fill-lime-accent text-lime-accent" />
        <span>4.9 Top Rated Picks</span>
      </FloatingBadge>

      <FloatingBadge
        duration={5.0}
        distance={7}
        delay={0.4}
        className="glass-panel pointer-events-none absolute bottom-6 left-1 hidden items-center gap-2 rounded-full px-3.5 py-2 text-[11px] font-medium shadow-xl sm:flex"
      >
        <Flame className="h-3.5 w-3.5 text-orange-400" />
        <span>Live Macro Estimates</span>
      </FloatingBadge>

      <FloatingBadge
        duration={4.2}
        distance={8}
        delay={1.2}
        className="glass-panel pointer-events-none absolute bottom-3 right-0 hidden items-center gap-2 rounded-full px-3.5 py-2 text-[11px] font-medium shadow-xl sm:flex"
      >
        <Sparkles className="h-3.5 w-3.5 text-lime-accent" />
        <span>English · Hinglish AI</span>
      </FloatingBadge>
    </div>
  );
}
