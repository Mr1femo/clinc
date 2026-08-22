"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { useAuth } from "@/features/auth/auth-provider";
import { api } from "@/lib/api";
import { Avatar, Badge, Button, Card, statusTone } from "@/components/ui/ui";

export default function DashboardPage() {
  const { hasRole } = useAuth();
  if (hasRole("CENTER_ADMIN", "SUPER_ADMIN", "MANAGER")) return <AdminDash />;
  if (hasRole("ACCOUNTANT")) return <FinanceDash />;
  if (hasRole("LAB_TECH")) return <LabDash />;
  if (hasRole("PHARMACIST")) return <PharmacyDash />;
  if (hasRole("NURSE")) return <NursingDash />;
  if (hasRole("RADIOLOGY_TECH")) return <RadiologyDash />;
  if (hasRole("REFERRAL_COORDINATOR")) return <ReferralDash />;
  if (hasRole("DOCTOR")) return <DoctorDash />;
  return <ReceptionDash />;
}

function DoctorDash() {
  const t = useTranslations();
  const locale = useLocale();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api<any>("/reports/doctor").then(setData).catch(() => setData({}));
  }, []);
  if (!data) return <p>{t("common.loading")}</p>;
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">{t("nav.dashboard")}</h1>
      <div className="grid md:grid-cols-4 gap-3">
        <Stat label={t("common.today")} value={data.appointmentCount ?? data.appointments?.length ?? 0} />
        <Stat label={t("common.waiting")} value={data.queueCount ?? data.queue?.length ?? 0} />
        <Stat label={t("common.pendingResults")} value={data.pendingResultsCount ?? data.pendingResults?.length ?? 0} />
        <Stat label={t("common.openOrders")} value={data.pendingOrdersCount ?? data.pendingOrders?.length ?? 0} />
      </div>
      <ApptTable rows={data.appointments ?? []} locale={locale} />
    </div>
  );
}

function ReceptionDash() {
  const t = useTranslations();
  const locale = useLocale();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api<any>("/reports/reception").then(setData).catch(() => setData({}));
  }, []);
  if (!data) return <p>{t("common.loading")}</p>;
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">{t("nav.dashboard")}</h1>
      <div className="grid md:grid-cols-3 gap-3">
        <Stat label={t("common.today")} value={data.appointmentCount ?? data.appointments?.length ?? 0} />
        <Stat label={t("common.waiting")} value={data.queueCount ?? data.queue?.length ?? 0} />
        <Stat label={t("status.BOOKED")} value={data.bookedCount ?? data.booked?.length ?? 0} />
      </div>
      <ApptTable rows={data.appointments ?? []} locale={locale} />
    </div>
  );
}

function FinanceDash() {
  const t = useTranslations();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api<any>("/reports/financial").then(setData).catch(() => setData({}));
  }, []);
  if (!data) return <p>{t("common.loading")}</p>;
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">{t("nav.dashboard")}</h1>
      <div className="grid md:grid-cols-3 gap-3">
        <Stat label={t("dash.revenue")} value={data.revenue} />
        <Stat label={t("dash.invoiced")} value={data.invoiced} />
        <Stat label={t("billing.title")} value={data.invoiceCount} />
      </div>
    </div>
  );
}

function LabDash() {
  const t = useTranslations();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api<any>("/reports/laboratory").then(setData).catch(() => setData({}));
  }, []);
  if (!data) return <p>{t("common.loading")}</p>;
  return (
    <QueueDash
      title={t("nav.laboratory")}
      cards={[
        [t("dash.newOrders"), data.newOrdersCount ?? data.newOrders?.length ?? 0],
        [t("dash.samplesWaiting"), data.samplesWaitingCount ?? data.samplesWaiting?.length ?? 0],
        [t("dash.inProgress"), data.inProgressCount ?? data.inProgress?.length ?? 0],
        [t("dash.awaitingVerification"), data.awaitingVerificationCount ?? data.awaitingVerification?.length ?? 0],
      ]}
      href="/laboratory"
    />
  );
}

function PharmacyDash() {
  const t = useTranslations();
  const locale = useLocale();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api<any>("/reports/pharmacy").then(setData).catch(() => setData({}));
  }, []);
  if (!data) return <p>{t("common.loading")}</p>;
  return (
    <div className="space-y-5">
      <QueueDash
        title={t("nav.pharmacy")}
        cards={[
          [t("dash.pending"), data.pendingCount ?? data.pending?.length ?? 0],
          [t("dash.processing"), data.processingCount ?? data.processing?.length ?? 0],
          [t("dash.dispensed"), data.dispensedCount ?? data.dispensed?.length ?? 0],
        ]}
        href="/pharmacy"
      />
      <div className="grid md:grid-cols-2 gap-3">
        <Card>
          <h3 className="font-medium mb-2">{t("dash.lowStock")}</h3>
          {(data.lowStock ?? []).map((m: any) => (
            <div key={m.id} className="text-sm py-1">
              {locale === "ar" ? m.nameAr : m.nameEn}
            </div>
          ))}
        </Card>
        <Card>
          <h3 className="font-medium mb-2">{t("dash.expiring")}</h3>
          {(data.expiring ?? []).map((l: any) => (
            <div key={l.id} className="text-sm py-1">
              {locale === "ar" ? l.medication?.nameAr : l.medication?.nameEn} · {l.batchNumber}
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

function NursingDash() {
  const t = useTranslations();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api<any>("/reports/nursing").then(setData).catch(() => setData({}));
  }, []);
  if (!data) return <p>{t("common.loading")}</p>;
  return (
    <QueueDash
      title={t("nav.nursing")}
      cards={[
        [t("common.waiting"), data.waitingCount ?? data.waiting?.length ?? 0],
        [t("dash.inProgress"), data.inProgressCount ?? data.inProgress?.length ?? 0],
        [t("dash.completed"), data.completedCount ?? data.completed?.length ?? 0],
      ]}
      href="/nursing"
    />
  );
}

function RadiologyDash() {
  const t = useTranslations();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api<any>("/reports/ops/radiology").then(setData).catch(() => setData({}));
  }, []);
  if (!data) return <p>{t("common.loading")}</p>;
  return (
    <QueueDash
      title={t("nav.radiology")}
      cards={[
        [t("dash.pending"), data.pendingCount ?? data.pending?.length ?? 0],
        [t("status.ACCEPTED"), data.acceptedCount ?? data.accepted?.length ?? 0],
        [t("dash.inProgress"), data.inProgressCount ?? data.inProgress?.length ?? 0],
        [t("dash.completed"), data.completedCount ?? data.completed?.length ?? 0],
      ]}
      href="/radiology"
    />
  );
}

function ReferralDash() {
  const t = useTranslations();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api<any>("/reports/ops/referrals").then(setData).catch(() => setData({}));
  }, []);
  if (!data) return <p>{t("common.loading")}</p>;
  return (
    <QueueDash
      title={t("nav.referrals")}
      cards={[
        [t("dash.pending"), data.pendingCount ?? data.pending?.length ?? 0],
        [t("status.ACCEPTED"), data.acceptedCount ?? data.accepted?.length ?? 0],
        [t("dash.inProgress"), data.inProgressCount ?? data.inProgress?.length ?? 0],
        [t("dash.completed"), data.completedCount ?? data.completed?.length ?? 0],
      ]}
      href="/referrals"
    />
  );
}

function AdminDash() {
  const t = useTranslations();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api<any>("/reports/admin").then(setData).catch(() => setData({}));
  }, []);
  if (!data) return <p>{t("common.loading")}</p>;
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">{t("nav.dashboard")}</h1>
      <div className="grid md:grid-cols-4 gap-3">
        <Stat label={t("dash.todayPatients")} value={data.patientsToday} />
        <Stat label={t("dash.visits")} value={data.visits} />
        <Stat label={t("dash.doctors")} value={data.doctors} />
        <Stat label={t("dash.revenue")} value={data.revenue} />
        <Stat label={t("dash.lab")} value={data.laboratoryActivity} />
        <Stat label={t("dash.pharmacy")} value={data.pharmacyActivity} />
        <Stat label={t("dash.nursing")} value={data.nursingActivity} />
        <Stat label={t("dash.invoiced")} value={data.invoiced} />
      </div>
    </div>
  );
}

function ApptTable({ rows, locale }: { rows: any[]; locale: string }) {
  const t = useTranslations();
  return (
    <Card>
      <h2 className="font-medium mb-3">{t("dash.todayPatients")}</h2>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-[var(--muted)] text-start">
            <th className="py-2">{t("common.patient")}</th>
            <th>{t("common.time")}</th>
            <th>{t("common.status")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a: any) => (
            <tr key={a.id} className="border-t border-[var(--line)]">
              <td className="py-2">
                <Link href={`/patients/${a.patient.id}`} className="flex items-center gap-2 font-medium">
                  <Avatar name={locale === "ar" ? a.patient.fullNameAr : a.patient.fullNameEn} size="sm" />
                  {locale === "ar" ? a.patient.fullNameAr : a.patient.fullNameEn}
                </Link>
              </td>
              <td>{new Date(a.startsAt).toLocaleTimeString()}</td>
              <td>
                <Badge tone={statusTone(a.status)}>{t(`status.${a.status}`)}</Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: unknown }) {
  return (
    <Card>
      <div className="text-xs text-[var(--muted)]">{label}</div>
      <div className="text-2xl font-semibold mt-1">{String(value ?? 0)}</div>
    </Card>
  );
}

function QueueDash({
  title,
  cards,
  href,
}: {
  title: string;
  cards: [string, number][];
  href?: string;
}) {
  const t = useTranslations();
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{title}</h1>
        {href ? (
          <Link href={href}>
            <Button variant="outline" type="button">
              {t("dash.openQueue")}
            </Button>
          </Link>
        ) : null}
      </div>
      <div className="grid md:grid-cols-4 gap-3">
        {cards.map(([label, value]) => (
          <Stat key={label} label={label} value={value} />
        ))}
      </div>
    </div>
  );
}
