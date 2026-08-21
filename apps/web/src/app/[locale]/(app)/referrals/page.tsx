"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api } from "@/lib/api";
import { Badge, Button, Card, Field, Input, Select, statusTone } from "@/components/ui/ui";
import { useAuth } from "@/features/auth/auth-provider";

function Empty({ text }: { text: string }) {
  return <p className="text-sm text-[var(--muted)]">{text}</p>;
}

export default function ReferralsPage() {
  const t = useTranslations();
  const locale = useLocale();
  const { has } = useAuth();
  const canProcess = has("referral:process");
  const [view, setView] = useState(canProcess ? "all" : "sent");
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [q, setQ] = useState("");
  const [substate, setSubstate] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [destinationKind, setDestinationKind] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<any>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");

  async function loadQueue() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), view });
      if (q.trim()) params.set("q", q.trim());
      if (substate) params.set("substate", substate);
      if (status) params.set("status", status);
      if (priority) params.set("priority", priority);
      if (destinationKind) params.set("destinationKind", destinationKind);
      const data = await api<any>(`/referral/queue?${params.toString()}`);
      setRows(data.items ?? []);
      setTotal(data.total ?? 0);
    } catch (e: any) {
      setError(e.message || t("common.error"));
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(id: string) {
    if (!id) {
      setDetail(null);
      return;
    }
    setDetail(await api<any>(`/referral/orders/${id}`));
  }

  useEffect(() => {
    loadQueue();
  }, [page, view, substate, status, priority, destinationKind]);

  useEffect(() => {
    if (!selectedId) return;
    loadDetail(selectedId).catch((e) => setError(e.message || t("common.error")));
  }, [selectedId]);

  async function run(key: string, fn: () => Promise<void>, success?: string) {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      await fn();
      if (success) setNotice(success);
      await loadQueue();
      if (selectedId) await loadDetail(selectedId);
    } catch (e: any) {
      setError(e.message || t("common.error"));
    } finally {
      setBusy("");
    }
  }

  function onSearch(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    loadQueue();
  }

  const pages = Math.max(1, Math.ceil(total / pageSize));
  const patientName = detail
    ? locale === "ar"
      ? detail.patient?.fullNameAr
      : detail.patient?.fullNameEn
    : "";
  const destinationLabel = useMemo(() => {
    if (!detail) return "";
    if (detail.destinationKind === "INTERNAL_DOCTOR") {
      return locale === "ar" ? detail.targetDoctor?.fullNameAr : detail.targetDoctor?.fullNameEn;
    }
    if (detail.destinationKind === "INTERNAL_DEPARTMENT") {
      return locale === "ar" ? detail.targetDepartment?.nameAr : detail.targetDepartment?.nameEn;
    }
    return [detail.externalName, detail.externalFacility].filter(Boolean).join(" · ");
  }, [detail, locale]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t("queue.referral")}</h1>
        <div className="flex flex-wrap gap-2">
          {canProcess ? (
            <Button variant={view === "all" ? "primary" : "outline"} onClick={() => { setView("all"); setPage(1); }}>
              {t("queue.referralAll")}
            </Button>
          ) : null}
          <Button variant={view === "sent" ? "primary" : "outline"} onClick={() => { setView("sent"); setPage(1); }}>
            {t("queue.referralSent")}
          </Button>
          <Button variant={view === "received" ? "primary" : "outline"} onClick={() => { setView("received"); setPage(1); }}>
            {t("queue.referralReceived")}
          </Button>
        </div>
      </div>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}

      <Card>
        <form className="grid gap-2 md:grid-cols-6" onSubmit={onSearch}>
          <Field label={t("app.search")}>
            <Input value={q} onChange={(e) => setQ(e.target.value)} />
          </Field>
          <Field label={t("queue.referralSubstate")}>
            <Select value={substate} onChange={(e) => { setSubstate(e.target.value); setPage(1); }}>
              <option value="">{t("common.all")}</option>
              {["PENDING", "ACCEPTED", "IN_PROGRESS", "COMPLETED", "REJECTED", "CANCELLED"].map((s) => (
                <option key={s} value={s}>{t(`status.${s}` as any)}</option>
              ))}
            </Select>
          </Field>
          <Field label={t("queue.coreStatus")}>
            <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">{t("common.all")}</option>
              {["PENDING", "ACCEPTED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "REJECTED"].map((s) => (
                <option key={s} value={s}>{t(`status.${s}` as any)}</option>
              ))}
            </Select>
          </Field>
          <Field label={t("common.priority")}>
            <Select value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }}>
              <option value="">{t("common.all")}</option>
              <option value="ROUTINE">ROUTINE</option>
              <option value="URGENT">URGENT</option>
              <option value="STAT">STAT</option>
            </Select>
          </Field>
          <Field label={t("queue.referralDestinationKind")}>
            <Select value={destinationKind} onChange={(e) => { setDestinationKind(e.target.value); setPage(1); }}>
              <option value="">{t("common.all")}</option>
              <option value="INTERNAL_DOCTOR">{t("queue.referralInternalDoctor")}</option>
              <option value="INTERNAL_DEPARTMENT">{t("queue.referralInternalDepartment")}</option>
              <option value="EXTERNAL">{t("queue.referralExternal")}</option>
            </Select>
          </Field>
          <div className="flex items-end">
            <Button type="submit">{t("app.search")}</Button>
          </div>
        </form>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Card className="space-y-2">
          {loading ? <p className="text-sm text-[var(--muted)]">{t("common.loading")}</p> : null}
          {!loading && rows.length === 0 ? <Empty text={t("common.empty")} /> : null}
          {rows.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setSelectedId(o.clinicalOrderId)}
              className={`w-full rounded-2xl border px-3 py-3 text-start ${
                selectedId === o.clinicalOrderId ? "border-brand-300 bg-brand-50" : "border-line bg-white"
              }`}
            >
              <div className="flex justify-between gap-2">
                <span className="font-medium">{o.orderNumber}</span>
                <Badge tone={statusTone(o.substate)}>{t(`status.${o.substate}` as any)}</Badge>
              </div>
              <div className="text-sm text-[var(--muted)]">
                {locale === "ar" ? o.patient?.fullNameAr : o.patient?.fullNameEn}
                {o.patient?.patientNumber ? ` · ${o.patient.patientNumber}` : ""}
              </div>
              <div className="mt-1 text-xs text-[var(--muted)]">{o.requestedService}</div>
              <div className="mt-1 flex flex-wrap gap-2">
                {o.priority ? <Badge tone="info">{o.priority}</Badge> : null}
                {!o.actionable ? <Badge tone="bad">{t(`status.${o.status}` as any)}</Badge> : null}
              </div>
            </button>
          ))}
          <div className="flex items-center justify-between pt-2 text-sm">
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t("common.prev")}</Button>
            <span>{page} / {pages}</span>
            <Button variant="outline" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>{t("common.next")}</Button>
          </div>
        </Card>

        <Card className="space-y-3">
          {!detail ? <Empty text={t("queue.selectOrder")} /> : null}
          {detail ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold">{detail.orderNumber}</h2>
                  <p className="text-sm text-[var(--muted)]">{patientName}</p>
                </div>
                <Badge tone={statusTone(detail.substate)}>{t(`status.${detail.substate}` as any)}</Badge>
              </div>
              <div className="grid gap-2 text-sm sm:grid-cols-2">
                <div><span className="text-[var(--muted)]">{t("queue.referralDestination")}:</span> {destinationLabel}</div>
                <div><span className="text-[var(--muted)]">{t("common.priority")}:</span> {detail.priority}</div>
                <div><span className="text-[var(--muted)]">{t("orders.reason")}:</span> {detail.reason}</div>
                <div><span className="text-[var(--muted)]">{t("queue.referralRequestedService")}:</span> {detail.requestedService}</div>
              </div>
              {detail.clinicalSummary ? (
                <div className="rounded-2xl border border-line bg-slate-50 p-3 text-sm">
                  <div className="mb-1 font-medium">{t("queue.referralClinicalSummary")}</div>
                  <p>{detail.clinicalSummary}</p>
                </div>
              ) : null}
              {canProcess && detail.actionable ? (
                <div className="flex flex-wrap gap-2">
                  {detail.substate === "PENDING" ? (
                    <>
                      <Button disabled={!!busy} onClick={() => run("accept", () => api(`/referral/orders/${detail.clinicalOrderId}/accept`, { method: "POST", body: JSON.stringify({ expectedVersion: detail.version }) }), t("queue.referralAccepted"))}>
                        {t("queue.referralAccept")}
                      </Button>
                      <Button variant="outline" disabled={!!busy} onClick={() => run("reject", () => api(`/referral/orders/${detail.clinicalOrderId}/reject`, { method: "POST", body: JSON.stringify({ expectedVersion: detail.version }) }), t("queue.referralRejected"))}>
                        {t("queue.referralReject")}
                      </Button>
                    </>
                  ) : null}
                  {detail.substate === "ACCEPTED" ? (
                    <Button disabled={!!busy} onClick={() => run("start", () => api(`/referral/orders/${detail.clinicalOrderId}/start`, { method: "POST", body: JSON.stringify({ expectedVersion: detail.version }) }), t("queue.referralStarted"))}>
                      {t("queue.referralStart")}
                    </Button>
                  ) : null}
                  {detail.substate === "IN_PROGRESS" ? (
                    <Button disabled={!!busy} onClick={() => run("complete", () => api(`/referral/orders/${detail.clinicalOrderId}/complete`, { method: "POST", body: JSON.stringify({ expectedVersion: detail.version }) }), t("queue.referralCompleted"))}>
                      {t("queue.referralComplete")}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
