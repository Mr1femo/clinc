"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api } from "@/lib/api";
import { Badge, Button, Card, Field, Input, Select, statusTone } from "@/components/ui/ui";
import { useAuth } from "@/features/auth/auth-provider";

function Empty({ text }: { text: string }) {
  return <p className="text-sm text-[var(--muted)]">{text}</p>;
}

function numOrUndef(value: string) {
  if (value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export default function NursingPage() {
  const t = useTranslations();
  const locale = useLocale();
  const { has } = useAuth();
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [q, setQ] = useState("");
  const [substate, setSubstate] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<any>(null);
  const [completeItemId, setCompleteItemId] = useState("");
  const [completeNotes, setCompleteNotes] = useState("");
  const [completeMedication, setCompleteMedication] = useState("");
  const [vitals, setVitals] = useState({
    systolic: "",
    diastolic: "",
    heartRate: "",
    respiratoryRate: "",
    temperature: "",
    spo2: "",
    glucose: "",
    weightKg: "",
    heightCm: "",
    notes: "",
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");

  const canProcess = has("nursing:process");
  const canVitals = has("vitals:write");

  async function loadQueue() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (q.trim()) params.set("q", q.trim());
      if (substate) params.set("substate", substate);
      if (status) params.set("status", status);
      if (priority) params.set("priority", priority);
      const data = await api<any>(`/nursing/queue?${params.toString()}`);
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
    const row = await api<any>(`/nursing/orders/${id}`);
    setDetail(row);
    const pending = (row.items ?? []).find((item: any) => !item.completed);
    setCompleteItemId(pending?.id ?? "");
  }

  useEffect(() => {
    loadQueue();
  }, [page, substate, status, priority]);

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
  const pendingItems = useMemo(() => (detail?.items ?? []).filter((item: any) => !item.completed), [detail]);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{t("queue.nursing")}</h1>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}

      <Card>
        <form className="grid gap-2 md:grid-cols-5" onSubmit={onSearch}>
          <Field label={t("app.search")}>
            <Input value={q} onChange={(e) => setQ(e.target.value)} />
          </Field>
          <Field label={t("queue.nursingSubstate")}>
            <Select
              value={substate}
              onChange={(e) => {
                setSubstate(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("common.all")}</option>
              {["PENDING", "ACCEPTED", "IN_PROGRESS", "COMPLETED"].map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}` as any)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("queue.coreStatus")}>
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("common.all")}</option>
              {["PENDING", "ACCEPTED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "REJECTED"].map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}` as any)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("common.priority")}>
            <Select
              value={priority}
              onChange={(e) => {
                setPriority(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("common.all")}</option>
              <option value="ROUTINE">ROUTINE</option>
              <option value="URGENT">URGENT</option>
              <option value="STAT">STAT</option>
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
              <div className="mt-1 flex flex-wrap gap-2">
                {o.priority ? <Badge tone="info">{o.priority}</Badge> : null}
                {!o.actionable ? <Badge tone="bad">{t(`status.${o.status}`)}</Badge> : null}
              </div>
            </button>
          ))}
          <div className="flex items-center justify-between pt-2 text-sm">
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              {t("common.prev")}
            </Button>
            <span>
              {page} / {pages}
            </span>
            <Button variant="outline" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
              {t("common.next")}
            </Button>
          </div>
        </Card>

        <Card className="space-y-3">
          {!detail ? <Empty text={t("queue.selectOrder")} /> : null}
          {detail ? (
            <>
              <div>
                <div className="text-xs text-[var(--muted)]">{detail.patient?.patientNumber ?? detail.patient?.mrn}</div>
                <h2 className="text-lg font-semibold">{patientName}</h2>
                <p className="text-sm text-[var(--muted)]">
                  {detail.patient?.dateOfBirth
                    ? new Date(detail.patient.dateOfBirth).toLocaleDateString(locale === "ar" ? "ar" : "en")
                    : ""}
                  {detail.patient?.gender ? ` · ${t(`patient.${String(detail.patient.gender).toLowerCase()}` as any)}` : ""}
                  {detail.patient?.phone ? ` · ${detail.patient.phone}` : ""}
                </p>
              </div>
              {(detail.patient?.allergies ?? []).length ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  {t("queue.allergyAlert")}: {detail.patient.allergies.map((a: any) => a.substance).join(", ")}
                </div>
              ) : null}
              {(detail.patient?.currentMeds ?? []).length ? (
                <div className="rounded-2xl border border-line px-3 py-2 text-sm">
                  <div className="font-medium">{t("queue.currentMeds")}</div>
                  {detail.patient.currentMeds.map((m: any, idx: number) => (
                    <div key={idx} className="text-[var(--muted)]">
                      {m.name}
                      {m.dose ? ` · ${m.dose}` : ""}
                      {m.frequency ? ` · ${m.frequency}` : ""}
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Badge tone="info">{detail.orderNumber}</Badge>
                <Badge tone={statusTone(detail.substate)}>{t(`status.${detail.substate}` as any)}</Badge>
                <Badge tone="info">{detail.priority}</Badge>
                {!detail.actionable ? <Badge tone="bad">{t(`status.${detail.status}`)}</Badge> : null}
              </div>
              <p className="text-sm text-[var(--muted)]">
                {locale === "ar" ? detail.orderingDoctor?.fullNameAr : detail.orderingDoctor?.fullNameEn}
                {detail.createdAt ? ` · ${new Date(detail.createdAt).toLocaleString(locale === "ar" ? "ar" : "en")}` : ""}
              </p>
              <div>
                <h3 className="mb-1 text-sm font-medium">{t("queue.procedures")}</h3>
                {(detail.items ?? []).map((item: any) => (
                  <div key={item.id} className="border-b border-[var(--line)] py-1 text-sm">
                    {locale === "ar" ? item.nameAr : item.nameEn}
                    {item.instructions ? ` · ${item.instructions}` : ""}
                    {item.completed ? ` · ${t("queue.completedProcedure")}` : ""}
                  </div>
                ))}
              </div>
              {(detail.records ?? []).length ? (
                <div>
                  <h3 className="mb-1 text-sm font-medium">{t("queue.procedureRecords")}</h3>
                  {detail.records.map((r: any) => (
                    <div key={r.id} className="text-sm text-[var(--muted)]">
                      {r.procedureDone} · {new Date(r.createdAt).toLocaleString(locale === "ar" ? "ar" : "en")}
                    </div>
                  ))}
                </div>
              ) : null}

              {detail.actionable && canProcess && detail.substate === "PENDING" ? (
                <Button
                  disabled={busy === "accept"}
                  onClick={() =>
                    run(
                      "accept",
                      async () => {
                        await api(`/nursing/orders/${detail.clinicalOrderId}/accept`, {
                          method: "POST",
                          body: JSON.stringify({ expectedVersion: detail.version }),
                        });
                      },
                      t("common.saved"),
                    )
                  }
                >
                  {t("common.accept")}
                </Button>
              ) : null}

              {detail.actionable && canProcess && detail.substate === "ACCEPTED" ? (
                <Button
                  disabled={busy === "start"}
                  onClick={() =>
                    run(
                      "start",
                      async () => {
                        await api(`/nursing/orders/${detail.clinicalOrderId}/start`, {
                          method: "POST",
                          body: JSON.stringify({ expectedVersion: detail.version }),
                        });
                      },
                      t("common.saved"),
                    )
                  }
                >
                  {t("common.start")}
                </Button>
              ) : null}

              {detail.actionable && canProcess && detail.substate === "IN_PROGRESS" && pendingItems.length ? (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!completeItemId) return;
                    if (!window.confirm(t("queue.confirmComplete"))) return;
                    run(
                      "complete",
                      async () => {
                        await api(`/nursing/orders/${detail.clinicalOrderId}/complete`, {
                          method: "POST",
                          body: JSON.stringify({
                            orderItemId: completeItemId,
                            notes: completeNotes || undefined,
                            medicationGiven: completeMedication || undefined,
                            expectedVersion: detail.version,
                          }),
                        });
                        setCompleteNotes("");
                        setCompleteMedication("");
                      },
                      t("common.saved"),
                    );
                  }}
                >
                  <Field label={t("queue.completeProcedure")}>
                    <Select value={completeItemId} onChange={(e) => setCompleteItemId(e.target.value)}>
                      {pendingItems.map((item: any) => (
                        <option key={item.id} value={item.id}>
                          {locale === "ar" ? item.nameAr : item.nameEn}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t("queue.medicationGiven")}>
                    <Input value={completeMedication} onChange={(e) => setCompleteMedication(e.target.value)} />
                  </Field>
                  <Field label={t("common.notes")}>
                    <Input value={completeNotes} onChange={(e) => setCompleteNotes(e.target.value)} />
                  </Field>
                  <Button type="submit" disabled={busy === "complete" || !completeItemId}>
                    {t("common.complete")}
                  </Button>
                </form>
              ) : null}

              {canVitals && detail.encounterId ? (
                <form
                  className="space-y-2 border-t border-[var(--line)] pt-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(
                      "vitals",
                      async () => {
                        await api("/nursing/vitals", {
                          method: "POST",
                          body: JSON.stringify({
                            encounterId: detail.encounterId,
                            clinicalOrderId: detail.clinicalOrderId,
                            systolic: numOrUndef(vitals.systolic),
                            diastolic: numOrUndef(vitals.diastolic),
                            heartRate: numOrUndef(vitals.heartRate),
                            respiratoryRate: numOrUndef(vitals.respiratoryRate),
                            temperature: numOrUndef(vitals.temperature),
                            spo2: numOrUndef(vitals.spo2),
                            glucose: numOrUndef(vitals.glucose),
                            weightKg: numOrUndef(vitals.weightKg),
                            heightCm: numOrUndef(vitals.heightCm),
                            notes: vitals.notes || undefined,
                          }),
                        });
                        setVitals({
                          systolic: "",
                          diastolic: "",
                          heartRate: "",
                          respiratoryRate: "",
                          temperature: "",
                          spo2: "",
                          glucose: "",
                          weightKg: "",
                          heightCm: "",
                          notes: "",
                        });
                      },
                      t("encounter.vitalsSaved"),
                    );
                  }}
                >
                  <h3 className="text-sm font-medium">{t("queue.vitalsSection")}</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Field label={t("encounter.systolic")}>
                      <Input value={vitals.systolic} onChange={(e) => setVitals({ ...vitals, systolic: e.target.value })} />
                    </Field>
                    <Field label={t("encounter.diastolic")}>
                      <Input value={vitals.diastolic} onChange={(e) => setVitals({ ...vitals, diastolic: e.target.value })} />
                    </Field>
                    <Field label={t("encounter.heartRate")}>
                      <Input value={vitals.heartRate} onChange={(e) => setVitals({ ...vitals, heartRate: e.target.value })} />
                    </Field>
                    <Field label={t("encounter.respiratoryRate")}>
                      <Input
                        value={vitals.respiratoryRate}
                        onChange={(e) => setVitals({ ...vitals, respiratoryRate: e.target.value })}
                      />
                    </Field>
                    <Field label={t("encounter.temperature")}>
                      <Input value={vitals.temperature} onChange={(e) => setVitals({ ...vitals, temperature: e.target.value })} />
                    </Field>
                    <Field label={t("encounter.spo2")}>
                      <Input value={vitals.spo2} onChange={(e) => setVitals({ ...vitals, spo2: e.target.value })} />
                    </Field>
                  </div>
                  <Button type="submit" disabled={busy === "vitals"}>
                    {t("queue.recordVitals")}
                  </Button>
                  {(detail.vitals ?? []).length ? (
                    <div className="text-sm text-[var(--muted)]">
                      {detail.vitals.slice(0, 3).map((v: any) => (
                        <div key={v.id}>
                          {new Date(v.recordedAt).toLocaleString(locale === "ar" ? "ar" : "en")}
                          {v.systolic != null ? ` · ${v.systolic}/${v.diastolic}` : ""}
                          {v.heartRate != null ? ` · HR ${v.heartRate}` : ""}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </form>
              ) : null}
            </>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
