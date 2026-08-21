"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAuth } from "@/features/auth/auth-provider";
import { api } from "@/lib/api";
import { Button, Card, Input } from "@/components/ui/ui";

type Preset = "today" | "yesterday" | "this_week" | "this_month" | "last_month" | "this_year" | "custom";

type DashboardResponse = {
  range: { preset: string; from: string; to: string; timezone: string };
  summary: {
    patients: { totalActive: number; newPatients: number; archived: number; growthPercent: number };
    appointments: {
      total: number;
      booked: number;
      arrived: number;
      inConsultation: number;
      completed: number;
      cancelled: number;
      noShow: number;
    };
    encounters: { total: number; open: number; completed: number; cancelled: number };
    orders: { total: number };
    laboratory: { total: number; pending: number; processing: number; verified: number };
    pharmacy: { total: number; processing: number; partialDispense: number; fullyDispensed: number };
    nursing: { orders: number; pendingProcedures: number; completedProcedures: number };
    radiology: { studiesOrdered: number; inProgress: number; completed: number };
    referrals: {
      sent: number;
      received: number;
      pending: number;
      accepted: number;
      completed: number;
      rejected: number;
    };
  };
  breakdown: {
    appointmentsByStatus: { status: string; count: number }[];
    encountersByStatus: { status: string; count: number }[];
    encountersByDoctor: { doctorId: string; nameAr: string | null; nameEn: string | null; count: number }[];
    encountersByDepartment: {
      departmentId: string;
      nameAr: string | null;
      nameEn: string | null;
      count: number;
    }[];
    ordersByType: { type: string; count: number }[];
    ordersByStatus: { status: string; count: number }[];
    ordersByPriority: { priority: string; count: number }[];
    laboratoryBySubstate: { substate: string; count: number }[];
    pharmacyBySubstate: { substate: string; count: number }[];
    nursingBySubstate: { substate: string; count: number }[];
    radiologyBySubstate: { substate: string; count: number }[];
    referralsBySubstate: { substate: string; count: number }[];
  };
  trend: {
    patients: { date: string; count: number }[];
    appointments: { date: string; count: number }[];
  };
};

const PRESETS: Preset[] = [
  "today",
  "yesterday",
  "this_week",
  "this_month",
  "last_month",
  "this_year",
  "custom",
];

export default function ReportsPage() {
  const t = useTranslations();
  const { has, hasRole } = useAuth();
  const canOrg = has("report:org") || hasRole("SUPER_ADMIN", "CENTER_ADMIN", "MANAGER");
  const financialOnly = has("report:financial") && !canOrg;

  if (financialOnly) return <FinancialFallback />;
  if (!canOrg) {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">{t("reports.title")}</h1>
        <p className="text-sm text-[var(--muted)]">{t("reports.noAccess")}</p>
      </div>
    );
  }
  return <ManagementDashboard />;
}

function FinancialFallback() {
  const t = useTranslations();
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Record<string, unknown>>("/reports/financial")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  if (error) return <ErrorState message={error} />;
  if (!data) return <p className="text-sm text-[var(--muted)]">{t("common.loading")}</p>;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{t("reports.financialOnly")}</h1>
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label={t("dash.revenue")} value={String(data.revenue ?? 0)} />
        <Kpi label={t("dash.invoiced")} value={String(data.invoiced ?? 0)} />
        <Kpi label={t("billing.title")} value={String(data.invoiceCount ?? 0)} />
      </div>
    </div>
  );
}

function ManagementDashboard() {
  const t = useTranslations();
  const locale = useLocale();
  const [preset, setPreset] = useState<Preset>("this_month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (preset === "custom" && (!from || !to)) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    const q = new URLSearchParams({ preset });
    if (preset === "custom") {
      q.set("from", from);
      q.set("to", to);
    }
    api<DashboardResponse>(`/reports/dashboard?${q}`)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e) => {
        if (!cancelled) {
          setData(null);
          setError(e.message || t("common.error"));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // from/to only applied via tick for custom ranges
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, tick, t]);

  const name = (ar: string | null, en: string | null) => (locale === "ar" ? ar || en : en || ar) || "—";

  const empty =
    data &&
    data.summary.appointments.total === 0 &&
    data.summary.encounters.total === 0 &&
    data.summary.orders.total === 0 &&
    data.summary.patients.newPatients === 0;

  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">{t("reports.title")}</h1>
        <p className="text-sm text-[var(--muted)]">{t("reports.subtitle")}</p>
      </header>

      <Card className="space-y-3">
        <div className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">{t("reports.range")}</div>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPreset(p)}
              className={`rounded-full px-3 py-1.5 text-sm transition ${
                preset === p ? "bg-brand-500 text-white" : "bg-slate-100 text-ink hover:bg-slate-200"
              }`}
            >
              {t(`reports.preset.${p}`)}
            </button>
          ))}
        </div>
        {preset === "custom" && (
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <label className="space-y-1 text-sm">
              <span className="text-[var(--muted)]">{t("reports.from")}</span>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-[var(--muted)]">{t("reports.to")}</span>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <div className="flex items-end">
              <Button type="button" disabled={!from || !to} onClick={() => setTick((x) => x + 1)}>
                {t("reports.apply")}
              </Button>
            </div>
          </div>
        )}
        {data?.range && (
          <p className="text-xs text-[var(--muted)]">
            {data.range.from} → {data.range.to} · {t("reports.timezone")}: {data.range.timezone}
          </p>
        )}
      </Card>

      {loading && <p className="text-sm text-[var(--muted)]">{t("common.loading")}</p>}
      {error && <ErrorState message={error} onRetry={() => setTick((x) => x + 1)} />}
      {!loading && !error && data && empty && (
        <p className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-[var(--muted)]">
          {t("reports.emptyRange")}
        </p>
      )}

      {!loading && !error && data && (
        <>
          <Section title={t("reports.sections.overview")}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi label={t("reports.kpi.activePatients")} value={data.summary.patients.totalActive} />
              <Kpi label={t("reports.kpi.appointments")} value={data.summary.appointments.total} />
              <Kpi label={t("reports.kpi.encounters")} value={data.summary.encounters.total} />
              <Kpi label={t("reports.kpi.orders")} value={data.summary.orders.total} />
              <Kpi label={t("reports.kpi.lab")} value={data.summary.laboratory.total} />
              <Kpi label={t("reports.kpi.pharmacy")} value={data.summary.pharmacy.total} />
              <Kpi label={t("reports.kpi.radiology")} value={data.summary.radiology.studiesOrdered} />
              <Kpi label={t("reports.kpi.referrals")} value={data.summary.referrals.sent + data.summary.referrals.received} />
            </div>
          </Section>

          <Section title={t("reports.sections.patients")}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi label={t("reports.kpi.activePatients")} value={data.summary.patients.totalActive} />
              <Kpi label={t("reports.kpi.newPatients")} value={data.summary.patients.newPatients} />
              <Kpi label={t("reports.kpi.archivedPatients")} value={data.summary.patients.archived} />
              <Kpi
                label={t("reports.kpi.growth")}
                value={`${data.summary.patients.growthPercent > 0 ? "+" : ""}${data.summary.patients.growthPercent}%`}
              />
            </div>
            <TrendChart title={t("reports.trend")} points={data.trend.patients} />
          </Section>

          <Section title={t("reports.sections.appointments")}>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <Kpi label="BOOKED" value={data.summary.appointments.booked} />
              <Kpi label="ARRIVED" value={data.summary.appointments.arrived} />
              <Kpi label="IN_CONSULTATION" value={data.summary.appointments.inConsultation} />
              <Kpi label="COMPLETED" value={data.summary.appointments.completed} />
              <Kpi label="CANCELLED" value={data.summary.appointments.cancelled} />
              <Kpi label="NO_SHOW" value={data.summary.appointments.noShow} />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <BarList
                title={t("reports.byStatus")}
                rows={data.breakdown.appointmentsByStatus.map((r) => ({ label: r.status, count: r.count }))}
              />
              <TrendChart title={t("reports.trend")} points={data.trend.appointments} />
            </div>
          </Section>

          <Section title={t("reports.sections.encounters")}>
            <div className="grid gap-3 sm:grid-cols-4">
              <Kpi label={t("common.all")} value={data.summary.encounters.total} />
              <Kpi label={t("common.open")} value={data.summary.encounters.open} />
              <Kpi label={t("common.complete")} value={data.summary.encounters.completed} />
              <Kpi label={t("common.cancel")} value={data.summary.encounters.cancelled} />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <BarList
                title={t("reports.byDoctor")}
                rows={data.breakdown.encountersByDoctor.map((r) => ({
                  label: name(r.nameAr, r.nameEn),
                  count: r.count,
                }))}
              />
              <BarList
                title={t("reports.byDepartment")}
                rows={data.breakdown.encountersByDepartment.map((r) => ({
                  label: name(r.nameAr, r.nameEn),
                  count: r.count,
                }))}
              />
            </div>
          </Section>

          <Section title={t("reports.sections.orders")}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi label={t("reports.kpi.orders")} value={data.summary.orders.total} />
              <Kpi label={t("reports.kpi.lab")} value={data.summary.laboratory.total} />
              <Kpi label={t("reports.kpi.pharmacy")} value={data.summary.pharmacy.total} />
              <Kpi label={t("reports.kpi.nursing")} value={data.summary.nursing.orders} />
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              <BarList
                title={t("reports.byType")}
                rows={data.breakdown.ordersByType.map((r) => ({ label: r.type, count: r.count }))}
              />
              <BarList
                title={t("reports.byStatus")}
                rows={data.breakdown.ordersByStatus.map((r) => ({ label: r.status, count: r.count }))}
              />
              <BarList
                title={t("reports.byPriority")}
                rows={data.breakdown.ordersByPriority.map((r) => ({ label: r.priority, count: r.count }))}
              />
            </div>
          </Section>

          <Section title={t("reports.sections.departments")}>
            <div className="grid gap-4 lg:grid-cols-2">
              <DeptCard
                title={t("reports.kpi.lab")}
                rows={[
                  ["pending", data.summary.laboratory.pending],
                  ["processing", data.summary.laboratory.processing],
                  ["verified", data.summary.laboratory.verified],
                ]}
              />
              <DeptCard
                title={t("reports.kpi.pharmacy")}
                rows={[
                  ["processing", data.summary.pharmacy.processing],
                  ["partial", data.summary.pharmacy.partialDispense],
                  ["fully", data.summary.pharmacy.fullyDispensed],
                ]}
              />
              <DeptCard
                title={t("reports.kpi.nursing")}
                rows={[
                  ["pending", data.summary.nursing.pendingProcedures],
                  ["completed", data.summary.nursing.completedProcedures],
                ]}
              />
              <DeptCard
                title={t("reports.kpi.radiology")}
                rows={[
                  ["ordered", data.summary.radiology.studiesOrdered],
                  ["inProgress", data.summary.radiology.inProgress],
                  ["completed", data.summary.radiology.completed],
                ]}
              />
              <DeptCard
                title={t("reports.kpi.referrals")}
                rows={[
                  ["sent", data.summary.referrals.sent],
                  ["received", data.summary.referrals.received],
                  ["pending", data.summary.referrals.pending],
                  ["accepted", data.summary.referrals.accepted],
                  ["completed", data.summary.referrals.completed],
                  ["rejected", data.summary.referrals.rejected],
                ]}
              />
              <BarList
                title={t("nav.radiology")}
                rows={data.breakdown.radiologyBySubstate.map((r) => ({ label: r.substate, count: r.count }))}
              />
            </div>
          </Section>
        </>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

function Kpi({ label, value }: { label: string; value: string | number }) {
  return (
    <Card className="!p-4">
      <div className="text-xs text-[var(--muted)]">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</div>
    </Card>
  );
}

function BarList({ title, rows }: { title: string; rows: { label: string; count: number }[] }) {
  const t = useTranslations();
  const max = useMemo(() => Math.max(1, ...rows.map((r) => r.count)), [rows]);
  if (!rows.length) {
    return (
      <Card>
        <div className="mb-3 text-sm font-medium">{title}</div>
        <p className="text-sm text-[var(--muted)]">{t("reports.emptyRange")}</p>
      </Card>
    );
  }
  return (
    <Card>
      <div className="mb-3 text-sm font-medium">{title}</div>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.label} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-ink">{r.label}</span>
              <span className="tabular-nums text-[var(--muted)]">{r.count}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-brand-500/80"
                style={{ width: `${Math.round((r.count / max) * 100)}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function TrendChart({ title, points }: { title: string; points: { date: string; count: number }[] }) {
  const t = useTranslations();
  const max = Math.max(1, ...points.map((p) => p.count));
  return (
    <Card>
      <div className="mb-3 text-sm font-medium">{title}</div>
      {!points.length ? (
        <p className="text-sm text-[var(--muted)]">{t("reports.emptyRange")}</p>
      ) : (
        <div className="flex h-28 items-end gap-1">
          {points.map((p) => (
            <div key={p.date} className="group relative flex min-w-0 flex-1 flex-col items-center justify-end">
              <div
                className="w-full max-w-[18px] rounded-t bg-brand-400/90"
                style={{ height: `${Math.max(4, Math.round((p.count / max) * 100))}%` }}
                title={`${p.date}: ${p.count}`}
              />
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function DeptCard({ title, rows }: { title: string; rows: [string, number][] }) {
  return (
    <Card>
      <div className="mb-3 text-sm font-medium">{title}</div>
      <dl className="grid grid-cols-2 gap-2">
        {rows.map(([k, v]) => (
          <div key={k} className="rounded-xl bg-slate-50 px-3 py-2">
            <dt className="text-[11px] uppercase tracking-wide text-[var(--muted)]">{k}</dt>
            <dd className="text-lg font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const t = useTranslations();
  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
      <p>
        {t("common.error")}: {message}
      </p>
      {onRetry && (
        <Button type="button" variant="outline" className="mt-2" onClick={onRetry}>
          {t("reports.apply")}
        </Button>
      )}
    </div>
  );
}
