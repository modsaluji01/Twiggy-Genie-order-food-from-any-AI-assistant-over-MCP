"use client";

import React from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  y?: number;
}

/**
 * Smooth GPU-accelerated scroll reveal wrapper using Framer Motion whileInView.
 */
export function ScrollReveal({
  children,
  className,
  delay = 0,
  y = 22,
}: ScrollRevealProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.5, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

interface FloatingBadgeProps {
  children: React.ReactNode;
  className?: string;
  duration?: number;
  distance?: number;
  delay?: number;
}

/**
 * Gently levitating glass badge used around 3D hero compositions.
 */
export function FloatingBadge({
  children,
  className,
  duration = 4.5,
  distance = 8,
  delay = 0,
}: FloatingBadgeProps) {
  return (
    <motion.div
      animate={{ y: [-distance, distance, -distance] }}
      transition={{
        duration,
        delay,
        repeat: Infinity,
        ease: "easeInOut",
      }}
      className={cn("will-change-transform", className)}
    >
      {children}
    </motion.div>
  );
}
