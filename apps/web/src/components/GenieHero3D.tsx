"use client";

import React, { Component, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Float, MeshDistortMaterial } from "@react-three/drei";
import { Flame, ShieldCheck, Sparkles, Star } from "lucide-react";
import type * as THREE from "three";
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

const ORBIT_NODES: Array<{
  radius: number;
  angle: number;
  y: number;
  size: number;
  color: string;
}> = [
  { radius: 1.95, angle: 0.3, y: 0.72, size: 0.16, color: "#C6F56A" },
  { radius: 2.1, angle: 1.9, y: 0.35, size: 0.13, color: "#F59E0B" },
  { radius: 1.88, angle: 3.3, y: 0.92, size: 0.15, color: "#34D399" },
  { radius: 2.2, angle: 4.8, y: 0.12, size: 0.12, color: "#FB7185" },
  { radius: 1.78, angle: 1.1, y: 1.25, size: 0.11, color: "#FDE047" },
  { radius: 2.0, angle: 4.0, y: 1.05, size: 0.1, color: "#F5F7FA" },
];

function SteamRings() {
  const r1 = useRef<THREE.Mesh | null>(null);
  const r2 = useRef<THREE.Mesh | null>(null);
  const r3 = useRef<THREE.Mesh | null>(null);

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    [r1.current, r2.current, r3.current].forEach((mesh, idx) => {
      if (!mesh) return;
      const phase = ((t * 0.45 + idx * 0.33) % 1);
      mesh.position.y = 0.25 + phase * 1.45;
      const scale = 0.45 + phase * 0.95;
      mesh.scale.set(scale, scale, 1);
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.sin(phase * Math.PI) * 0.38;
    });
  });

  return (
    <group>
      {[r1, r2, r3].map((ref, idx) => (
        <mesh key={idx} ref={ref} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.4, 0]}>
          <torusGeometry args={[0.7, 0.025, 8, 48]} />
          <meshBasicMaterial color="#F5F7FA" transparent opacity={0.25} />
        </mesh>
      ))}
    </group>
  );
}

function GourmetGenieScene({ reducedMotion }: { reducedMotion: boolean }) {
  const rootRef = useRef<THREE.Group | null>(null);
  const ringARef = useRef<THREE.Mesh | null>(null);
  const ringBRef = useRef<THREE.Mesh | null>(null);
  const ringCRef = useRef<THREE.Mesh | null>(null);
  const garnishRef = useRef<THREE.Group | null>(null);
  const orbRef = useRef<THREE.Mesh | null>(null);

  const spicePositions = useMemo(() => {
    const pts: Array<[number, number, number]> = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r = 1.45 + ((i * 7) % 5) * 0.24;
      const y = -0.35 + ((i * 11) % 8) * 0.25;
      pts.push([Math.cos(a) * r, y, Math.sin(a) * r]);
    }
    return pts;
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.getElapsedTime();
    const speed = reducedMotion ? 0.25 : 1;

    if (rootRef.current) {
      const targetRotY = state.pointer.x * 0.55 + Math.sin(t * 0.35 * speed) * 0.45;
      const targetRotX = -state.pointer.y * 0.28 + Math.sin(t * 0.55 * speed) * 0.08;
      rootRef.current.rotation.y += (targetRotY - rootRef.current.rotation.y) * Math.min(1, dt * 4);
      rootRef.current.rotation.x += (targetRotX - rootRef.current.rotation.x) * Math.min(1, dt * 4);
      rootRef.current.position.y = -0.18 + Math.sin(t * 1.15 * speed) * 0.14;
    }
    if (orbRef.current) {
      orbRef.current.rotation.y += dt * 0.9 * speed;
      orbRef.current.position.y = 0.78 + Math.sin(t * 1.9 * speed) * 0.12;
    }
    if (ringARef.current) {
      ringARef.current.rotation.z += dt * 0.85 * speed;
      ringARef.current.rotation.x = 1.15 + Math.sin(t * 0.5 * speed) * 0.18;
    }
    if (ringBRef.current) {
      ringBRef.current.rotation.z -= dt * 0.55 * speed;
      ringBRef.current.rotation.y += dt * 0.45 * speed;
    }
    if (ringCRef.current) {
      ringCRef.current.rotation.y -= dt * 0.65 * speed;
    }
    if (garnishRef.current) {
      garnishRef.current.rotation.y = -t * 0.65 * speed;
    }
  });

  return (
    <>
      <ambientLight intensity={0.85} color="#e2e8f0" />
      <directionalLight position={[4.5, 6.5, 4]} intensity={2.3} color="#ffffff" />
      <pointLight position={[-3.2, 2.8, 2.2]} intensity={3.2} color="#c6f56a" distance={11} />
      <pointLight position={[3.4, -0.8, 3.2]} intensity={2.2} color="#f59e0b" distance={10} />
      <pointLight position={[0, 3.8, -3]} intensity={1.8} color="#38bdf8" distance={9} />

      <Float
        speed={reducedMotion ? 0.5 : 2.6}
        rotationIntensity={reducedMotion ? 0.05 : 0.28}
        floatIntensity={reducedMotion ? 0.1 : 0.65}
      >
        <group ref={rootRef} position={[0, -0.18, 0]}>
          {/* Brightened metallic ceramic bowl body */}
          <mesh position={[0, -0.26, 0]}>
            <cylinderGeometry args={[1.44, 0.82, 0.78, 56, 1, false]} />
            <meshStandardMaterial
              color="#263345"
              roughness={0.22}
              metalness={0.62}
            />
          </mesh>

          {/* Warm brass base pedestal ring */}
          <mesh position={[0, -0.66, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.8, 0.05, 16, 48]} />
            <meshStandardMaterial
              color="#F59E0B"
              emissive="#D97706"
              emissiveIntensity={0.45}
              roughness={0.25}
              metalness={0.85}
            />
          </mesh>

          {/* Glowing lime rim */}
          <mesh position={[0, 0.13, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[1.44, 0.068, 24, 64]} />
            <meshStandardMaterial
              color="#C6F56A"
              emissive="#9BCB45"
              emissiveIntensity={0.85}
              roughness={0.18}
              metalness={0.55}
            />
          </mesh>

          {/* Rich saffron curry surface */}
          <mesh position={[0, 0.09, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[1.36, 48]} />
            <meshStandardMaterial
              color="#EA580C"
              emissive="#C2410C"
              emissiveIntensity={0.42}
              roughness={0.2}
              metalness={0.1}
            />
          </mesh>

          {/* Animated floating AI Genie culinary orb */}
          <mesh ref={orbRef} position={[0, 0.78, 0]}>
            <sphereGeometry args={[0.5, 48, 48]} />
            <MeshDistortMaterial
              color="#C6F56A"
              emissive="#9BCB45"
              emissiveIntensity={0.72}
              roughness={0.12}
              metalness={0.28}
              distort={reducedMotion ? 0.08 : 0.34}
              speed={reducedMotion ? 0.5 : 2.6}
            />
          </mesh>

          {/* Animated translucent steam rings */}
          <SteamRings />

          {/* Charred paneer & herb toppings */}
          <mesh position={[-0.64, 0.24, 0.36]} rotation={[0.4, 0.5, 0.2]}>
            <boxGeometry args={[0.3, 0.24, 0.3]} />
            <meshStandardMaterial color="#FEF3C7" roughness={0.38} />
          </mesh>
          <mesh position={[0.66, 0.24, -0.26]} rotation={[0.2, 0.9, 0.5]}>
            <boxGeometry args={[0.28, 0.22, 0.28]} />
            <meshStandardMaterial color="#FDE68A" roughness={0.38} />
          </mesh>
          <mesh position={[0.16, 0.22, 0.76]}>
            <sphereGeometry args={[0.18, 24, 24]} />
            <meshStandardMaterial color="#10B981" emissive="#059669" emissiveIntensity={0.3} roughness={0.3} />
          </mesh>
          <mesh position={[-0.48, 0.22, -0.62]}>
            <sphereGeometry args={[0.16, 24, 24]} />
            <meshStandardMaterial color="#EF4444" emissive="#DC2626" emissiveIntensity={0.3} roughness={0.28} />
          </mesh>

          {/* Counter-rotating glowing orbital rings */}
          <mesh ref={ringARef} position={[0, 0.45, 0]} rotation={[1.15, 0.25, 0]}>
            <torusGeometry args={[1.95, 0.032, 16, 96]} />
            <meshStandardMaterial
              color="#C6F56A"
              emissive="#C6F56A"
              emissiveIntensity={0.95}
              transparent
              opacity={0.88}
            />
          </mesh>
          <mesh ref={ringBRef} position={[0, 0.44, 0]} rotation={[1.42, -0.55, 0.3]}>
            <torusGeometry args={[2.28, 0.02, 16, 96]} />
            <meshStandardMaterial
              color="#F59E0B"
              emissive="#F59E0B"
              emissiveIntensity={0.6}
              transparent
              opacity={0.7}
            />
          </mesh>
          <mesh ref={ringCRef} position={[0, 0.48, 0]} rotation={[0.45, 0.65, 0.2]}>
            <torusGeometry args={[1.7, 0.015, 16, 96]} />
            <meshStandardMaterial
              color="#F5F7FA"
              emissive="#94A3B8"
              emissiveIntensity={0.35}
              transparent
              opacity={0.5}
            />
          </mesh>

          {/* Orbiting flavor spheres */}
          <group ref={garnishRef}>
            {ORBIT_NODES.map((node, i) => (
              <mesh
                key={i}
                position={[
                  Math.cos(node.angle) * node.radius,
                  node.y,
                  Math.sin(node.angle) * node.radius,
                ]}
              >
                <sphereGeometry args={[node.size, 24, 24]} />
                <meshStandardMaterial
                  color={node.color}
                  emissive={node.color}
                  emissiveIntensity={0.55}
                  roughness={0.2}
                  metalness={0.25}
                />
              </mesh>
            ))}
          </group>

          {/* Floating golden & lime spice motes */}
          {spicePositions.map((pos, i) => (
            <mesh key={`sp-${i}`} position={pos}>
              <sphereGeometry args={[0.036, 10, 10]} />
              <meshBasicMaterial
                color={i % 3 === 0 ? "#C6F56A" : i % 3 === 1 ? "#F59E0B" : "#F5F7FA"}
                transparent
                opacity={0.85}
              />
            </mesh>
          ))}
        </group>
      </Float>

      <ContactShadows
        position={[0, -1.3, 0]}
        opacity={0.55}
        scale={7.5}
        blur={2.2}
        far={4}
        color="#0B1018"
      />
    </>
  );
}

/* Vibrant animated CSS 3D fallback for mobile / WebGL-disabled browsers */
function HeroVisualFallback() {
  return (
    <div
      className="relative mx-auto flex aspect-square w-full max-w-[380px] items-center justify-center"
      aria-label="Twiggy Genie animated food showcase"
    >
      <div className="orbit-ring-spin absolute inset-4 rounded-full border-2 border-lime-accent/35 border-t-lime-accent" />
      <div className="orbit-ring-reverse absolute inset-11 rounded-full border border-dashed border-amber-400/45 border-r-amber-400" />
      <div className="animate-hero-float relative h-44 w-44 overflow-hidden rounded-full border-2 border-lime-accent/70 shadow-[0_24px_65px_rgba(198,245,106,0.28)]">
        <img
          src="/images/dishes/butter-chicken.jpg"
          alt="Twiggy Genie signature dish"
          className="h-full w-full object-cover"
        />
      </div>
    </div>
  );
}

export function GenieHero3D() {
  const [webglOk, setWebglOk] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    setWebglOk(canUseWebGL());
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const mq = window.matchMedia("(max-width: 767px)");
    setIsMobile(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[460px]">
      {/* Animated pulsing lime ambient aura */}
      <div
        className="animate-pulse-aura pointer-events-none absolute inset-4 rounded-full bg-[radial-gradient(circle,rgba(198,245,106,0.22),rgba(245,158,11,0.08)_45%,transparent_72%)] blur-2xl"
        aria-hidden="true"
      />

      {webglOk && !isMobile ? (
        <CanvasErrorBoundary fallback={<HeroVisualFallback />}>
          <Canvas
            dpr={[1, 1.75]}
            camera={{ position: [0, 1.4, 5.2], fov: 39 }}
            gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
            className="h-full w-full"
          >
            <GourmetGenieScene reducedMotion={reducedMotion} />
          </Canvas>
        </CanvasErrorBoundary>
      ) : (
        <HeroVisualFallback />
      )}

      {/* Animated floating glassmorphic status chips */}
      <FloatingBadge
        duration={4.8}
        distance={7}
        className="glass-panel pointer-events-none absolute left-0 top-8 hidden items-center gap-2 rounded-full px-3.5 py-2 text-[11px] font-medium shadow-xl sm:flex"
      >
        <ShieldCheck className="h-3.5 w-3.5 text-lime-accent" />
        <span>TrustShield Verified</span>
      </FloatingBadge>

      <FloatingBadge
        duration={5.4}
        distance={9}
        delay={0.8}
        className="glass-panel pointer-events-none absolute right-0 top-14 hidden items-center gap-2 rounded-full px-3.5 py-2 text-[11px] font-medium shadow-xl sm:flex"
      >
        <Star className="h-3.5 w-3.5 fill-lime-accent text-lime-accent" />
        <span>4.9 Top Rated Picks</span>
      </FloatingBadge>

      <FloatingBadge
        duration={5.0}
        distance={7}
        delay={0.4}
        className="glass-panel pointer-events-none absolute bottom-10 left-2 hidden items-center gap-2 rounded-full px-3.5 py-2 text-[11px] font-medium shadow-xl sm:flex"
      >
        <Flame className="h-3.5 w-3.5 text-orange-400" />
        <span>Live Macro Estimates</span>
      </FloatingBadge>

      <FloatingBadge
        duration={4.2}
        distance={8}
        delay={1.2}
        className="glass-panel pointer-events-none absolute bottom-6 right-2 hidden items-center gap-2 rounded-full px-3.5 py-2 text-[11px] font-medium shadow-xl sm:flex"
      >
        <Sparkles className="h-3.5 w-3.5 text-lime-accent" />
        <span>English · Hinglish AI</span>
      </FloatingBadge>
    </div>
  );
}
