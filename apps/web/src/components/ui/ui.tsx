"use client";

import clsx from "clsx";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

export function cn(...v: Array<string | false | null | undefined>) {
  return clsx(v);
}

const AVATAR_TONES = ["bg-[#dbeafe] text-[#2563eb]", "bg-[#fce7f3] text-[#be185d]", "bg-[#ede9fe] text-[#6d28d9]", "bg-[#d1fae5] text-[#047857]", "bg-[#ffedd5] text-[#c2410c]"];

export function initials(name?: string) {
  if (!name) return "•";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

export function Avatar({ name, size = "md" }: { name?: string; size?: "sm" | "md" | "lg" }) {
  const tone = AVATAR_TONES[(name ?? "").length % AVATAR_TONES.length];
  const dim = size === "sm" ? "h-8 w-8 text-[10px]" : size === "lg" ? "h-12 w-12 text-sm" : "h-10 w-10 text-xs";
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold", dim, tone)}>
      {initials(name)}
    </span>
  );
}

export function Button({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" | "outline" }) {
  const styles = {
    primary: "bg-brand-500 text-white hover:bg-brand-600 shadow-sm",
    ghost: "bg-transparent text-brand-700 hover:bg-brand-50",
    danger: "bg-rose-500 text-white hover:bg-rose-600",
    outline: "border border-line bg-white text-ink hover:bg-slate-50",
  };
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium disabled:opacity-50",
        styles[variant],
        className,
      )}
      {...props}
    />
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className="w-full rounded-2xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink outline-none placeholder:text-muted focus:border-brand-400 focus:ring-4 focus:ring-brand-50"
      {...props}
    />
  );
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className="w-full rounded-2xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-50"
      {...props}
    />
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-2xl border border-line bg-white p-5 shadow-card", className)}>{children}</div>;
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "ok" | "warn" | "bad" | "info";
}) {
  const map = {
    neutral: "bg-slate-50 text-slate-500 border-slate-200",
    ok: "bg-violet-50 text-violet-600 border-violet-200",
    warn: "bg-sky-50 text-sky-600 border-sky-200",
    bad: "bg-rose-50 text-rose-500 border-rose-200",
    info: "bg-brand-50 text-brand-700 border-brand-200",
  };
  return (
    <span className={cn("inline-flex items-center rounded-lg border px-2.5 py-0.5 text-[11px] font-medium", map[tone])}>
      {children}
    </span>
  );
}

export function statusTone(status?: string) {
  if (!status) return "neutral" as const;
  if (["COMPLETED", "VERIFIED", "PAID", "FULLY_DISPENSED", "ACTIVE", "CLOSED"].includes(status)) return "ok" as const;
  if (["BOOKED", "OPEN"].includes(status)) return "info" as const;
  if (["PENDING", "NEW", "RESULT_ENTERED", "PARTIALLY_PAID", "PARTIALLY_DISPENSED", "ARCHIVED", "INACTIVE"].includes(status))
    return "warn" as const;
  if (["ARRIVED", "IN_CONSULTATION", "IN_PROGRESS", "ACCEPTED"].includes(status)) return "warn" as const;
  if (["CANCELLED", "REJECTED", "VOID", "NO_SHOW"].includes(status)) return "bad" as const;
  return "info" as const;
}

export function Field({
  label,
  children,
  required,
  hint,
}: {
  label: string;
  children: ReactNode;
  required?: boolean;
  hint?: string;
}) {
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="text-xs font-medium text-muted">
        {label}
        {required ? <span className="text-rose-500"> *</span> : null}
      </span>
      {children}
      {hint ? <span className="block text-[11px] text-muted">{hint}</span> : null}
    </label>
  );
}
