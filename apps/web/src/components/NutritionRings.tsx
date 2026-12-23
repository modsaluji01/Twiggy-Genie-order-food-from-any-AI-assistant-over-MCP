"use client";

import { motion } from "framer-motion";
import type { DishNutritionProfile } from "@twiggy/shared";

interface RingProps {
  value: number;
  max: number;
  label: string;
  unit: string;
  size?: number;
  strokeWidth?: number;
  color?: string;
  delay?: number;
}

function CircularRing({
  value,
  max,
  label,
  unit,
  size = 104,
  strokeWidth = 7,
  color = "#C6F56A",
  delay = 0,
}: RingProps) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0.03, Math.min(1, value / Math.max(1, max)));
  const targetOffset = circumference * (1 - pct);

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          role="img"
          aria-label={`${label}: ${value} ${unit}`}
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="rgba(245, 247, 250, 0.09)"
            strokeWidth={strokeWidth}
          />
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: targetOffset }}
            transition={{ duration: 0.9, delay, ease: "easeOut" }}
            style={{ filter: `drop-shadow(0 0 8px ${color}55)` }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span
            className={`font-bold tracking-tight text-foreground ${
              size >= 140 ? "text-3xl" : "text-lg"
            }`}
          >
            {value}
          </span>
          <span className="text-[10px] font-medium uppercase tracking-wider text-muted">
            {unit}
          </span>
        </div>
      </div>
      <span className="text-xs font-medium text-muted">{label}</span>
    </div>
  );
}

interface NutritionRingsProps {
  nutrition: DishNutritionProfile;
}

/**
 * Animated dark-glass circular SVG nutrition panel inspired by modern fitness/food apps.
 * Displays Calories prominently alongside Protein, Carbs, and Total Fat rings.
 */
export function NutritionRings({ nutrition }: NutritionRingsProps) {
  return (
    <div className="glass-panel rounded-lg p-6 sm:p-8">
      <div className="flex flex-col items-center gap-6 md:flex-row md:justify-around">
        <CircularRing
          value={nutrition.calories}
          max={900}
          label="Calories (est.)"
          unit="kcal"
          size={156}
          strokeWidth={10}
          color="#C6F56A"
          delay={0}
        />

        <div className="grid grid-cols-3 gap-5 sm:gap-8">
          <CircularRing
            value={nutrition.proteinG}
            max={50}
            label="Protein"
            unit="g"
            size={104}
            strokeWidth={7}
            color="#34D399"
            delay={0.1}
          />
          <CircularRing
            value={nutrition.carbsG}
            max={100}
            label="Carbs"
            unit="g"
            size={104}
            strokeWidth={7}
            color="#9BCB45"
            delay={0.18}
          />
          <CircularRing
            value={nutrition.fatG}
            max={50}
            label="Fat"
            unit="g"
            size={104}
            strokeWidth={7}
            color="#F59E0B"
            delay={0.26}
          />
        </div>
      </div>

      {/* Secondary micro-metrics */}
      <div className="mt-6 grid grid-cols-3 gap-3 border-t border-border pt-5 text-center">
        <div>
          <p className="text-[11px] text-muted">Fibre (est.)</p>
          <p className="mt-0.5 text-base font-bold text-foreground">
            {nutrition.fiberG} <span className="text-xs font-normal text-muted">g</span>
          </p>
        </div>
        <div>
          <p className="text-[11px] text-muted">Sugar (est.)</p>
          <p className="mt-0.5 text-base font-bold text-foreground">
            {nutrition.sugarG} <span className="text-xs font-normal text-muted">g</span>
          </p>
        </div>
        <div>
          <p className="text-[11px] text-muted">Sodium (est.)</p>
          <p className="mt-0.5 text-base font-bold text-foreground">
            {nutrition.sodiumMg} <span className="text-xs font-normal text-muted">mg</span>
          </p>
        </div>
      </div>
    </div>
  );
}
