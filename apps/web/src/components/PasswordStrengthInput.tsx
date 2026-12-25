"use client";

import { useState } from "react";
import { CheckCircle2, Circle, Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/skeleton";

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: "Too weak" | "Weak" | "Fair" | "Good" | "Strong";
  textClass: string;
  barClass: string;
  isStrong: boolean;
  checks: {
    length: boolean;
    upper: boolean;
    lower: boolean;
    number: boolean;
    symbol: boolean;
  };
  missing: string[];
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const checks = {
    length: password.length >= 8,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    number: /[0-9]/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password),
  };

  const missing: string[] = [];
  if (!checks.length) missing.push("8+ characters");
  if (!checks.upper) missing.push("an uppercase letter");
  if (!checks.lower) missing.push("a lowercase letter");
  if (!checks.number) missing.push("a number");
  if (!checks.symbol) missing.push("a symbol (!@#$%)");

  const passedCount = Object.values(checks).filter(Boolean).length;
  const bonusLength = password.length >= 12 ? 1 : 0;
  const rawScore = password.length === 0 ? 0 : Math.min(4, Math.floor(((passedCount + bonusLength) / 6) * 4));
  const isStrong = passedCount === 5;
  const score = (isStrong ? 4 : Math.min(3, rawScore)) as 0 | 1 | 2 | 3 | 4;

  const meta: Record<
    0 | 1 | 2 | 3 | 4,
    { label: PasswordStrengthResult["label"]; textClass: string; barClass: string }
  > = {
    0: { label: "Too weak", textClass: "text-muted", barClass: "bg-border" },
    1: { label: "Weak", textClass: "text-red-400", barClass: "bg-red-500" },
    2: { label: "Fair", textClass: "text-amber-400", barClass: "bg-amber-500" },
    3: { label: "Good", textClass: "text-sky-400", barClass: "bg-sky-400" },
    4: { label: "Strong", textClass: "text-lime-accent", barClass: "bg-lime-accent" },
  };

  return {
    score,
    ...meta[score],
    isStrong,
    checks,
    missing,
  };
}

/** Generate a cryptographically strong password guaranteed to satisfy all 5 rules. */
export function generateStrongPassword(length = 14): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*-_";
  const all = upper + lower + digits + symbols;

  const rand = (max: number) => {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return (arr[0] ?? 0) % max;
  };

  const chars = [
    upper[rand(upper.length)]!,
    lower[rand(lower.length)]!,
    digits[rand(digits.length)]!,
    symbols[rand(symbols.length)]!,
  ];

  while (chars.length < length) {
    chars.push(all[rand(all.length)]!);
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }

  return chars.join("");
}

const RULE_ITEMS: Array<{ key: keyof PasswordStrengthResult["checks"]; label: string }> = [
  { key: "length", label: "8+ characters" },
  { key: "upper", label: "Uppercase (A–Z)" },
  { key: "lower", label: "Lowercase (a–z)" },
  { key: "number", label: "Number (0–9)" },
  { key: "symbol", label: "Symbol (!@#$%)" },
];

export function PasswordStrengthInput({
  id,
  label = "Password",
  value,
  onChange,
  placeholder,
  required = true,
  minLength,
  autoComplete,
  showStrength = false,
  showGenerator = false,
}: {
  id: string;
  label?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  required?: boolean;
  minLength?: number;
  autoComplete?: string;
  showStrength?: boolean;
  showGenerator?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const strength = evaluatePasswordStrength(value);

  const handleGenerate = () => {
    const generated = generateStrongPassword(14);
    onChange(generated);
    setVisible(true);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        {showGenerator ? (
          <button
            type="button"
            onClick={handleGenerate}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-lime-accent transition-opacity hover:opacity-80"
          >
            <KeyRound className="h-3 w-3" />
            Suggest strong
          </button>
        ) : null}
      </div>

      <div className="relative">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          required={required}
          minLength={minLength}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="pr-10 font-mono text-[13px] tracking-wide placeholder:font-sans placeholder:tracking-normal"
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? "Hide input characters" : "Show input characters"}
          aria-pressed={visible}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted transition-colors hover:text-foreground"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>

      {showStrength ? (
        <div className="space-y-2 rounded-md border border-border bg-canvas/50 p-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="inline-flex items-center gap-1 text-muted">
              <ShieldCheck className="h-3.5 w-3.5 text-lime-accent" />
              Password strength
            </span>
            <span className={cn("font-semibold", strength.textClass)}>
              {value.length === 0 ? "Enter a password" : strength.label}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
            {[1, 2, 3, 4].map((segment) => (
              <div
                key={segment}
                className={cn(
                  "h-1.5 rounded-full transition-colors duration-200",
                  value.length > 0 && strength.score >= segment
                    ? strength.barClass
                    : "bg-surface-hover",
                )}
              />
            ))}
          </div>

          <ul className="grid grid-cols-2 gap-x-2 gap-y-1 pt-0.5 text-[11px]">
            {RULE_ITEMS.map((rule) => {
              const ok = strength.checks[rule.key];
              return (
                <li
                  key={rule.key}
                  className={cn(
                    "inline-flex items-center gap-1.5 transition-colors",
                    ok ? "text-lime-accent" : "text-muted",
                  )}
                >
                  {ok ? (
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                  ) : (
                    <Circle className="h-3 w-3 shrink-0 opacity-60" />
                  )}
                  <span>{rule.label}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
