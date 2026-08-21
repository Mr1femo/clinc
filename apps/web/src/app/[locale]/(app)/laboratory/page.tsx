"use client";

import { FormEvent, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api } from "@/lib/api";
import { Badge, Button, Card, Field, Input, Select, statusTone } from "@/components/ui/ui";
import { useAuth } from "@/features/auth/auth-provider";

function Empty({ text }: { text: string }) {
  return <p className="text-sm text-[var(--muted)]">{text}</p>;
}

export default function LabPage() {
  const t = useTranslations();
  const locale = useLocale();
  const { has } = useAuth();
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [q, setQ] = useState("");
  const [substate, setSubstate] = useState("");
  const [priority, setPriority] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<any>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [flags, setFlags] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");

  const canProcess = has("lab:process");
  const canVerify = has("lab:verify");

  async function loadQueue() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (q.trim()) params.set("q", q.trim());
      if (substate) params.set("substate", substate);
      if (priority) params.set("priority", priority);
      const data = await api<any>(`/laboratory/queue?${params.toString()}`);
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
    const row = await api<any>(`/laboratory/orders/${id}`);
    setDetail(row);
    const next: Record<string, string> = {};
    for (const item of row.items ?? []) next[item.id] = "";
    setValues(next);
    setFlags({});
  }

  useEffect(() => {
    loadQueue();
  }, [page, substate, priority]);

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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t("queue.lab")}</h1>
        <p className="text-sm text-[var(--muted)]">{total}</p>
      </div>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}

      <Card>
        <form className="grid gap-2 md:grid-cols-4" onSubmit={onSearch}>
          <Field label={t("app.search")}>
            <Input value={q} onChange={(e) => setQ(e.target.value)} />
          </Field>
          <Field label={t("common.status")}>
            <Select
              value={substate}
              onChange={(e) => {
                setSubstate(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("common.all")}</option>
              {["NEW", "ACCEPTED", "SAMPLE_COLLECTED", "PROCESSING", "RESULT_ENTERED", "VERIFIED"].map((s) => (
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
              <div className="mt-1 flex gap-2">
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
                  {detail.patient?.dateOfBirth ? new Date(detail.patient.dateOfBirth).toLocaleDateString(locale === "ar" ? "ar" : "en") : ""}
                  {detail.patient?.gender ? ` · ${t(`patient.${String(detail.patient.gender).toLowerCase()}` as any)}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge tone="info">{detail.orderNumber}</Badge>
                <Badge tone={statusTone(detail.substate)}>{t(`status.${detail.substate}` as any)}</Badge>
                <Badge tone="info">{detail.priority}</Badge>
              </div>
              <p className="text-sm text-[var(--muted)]">
                {locale === "ar" ? detail.orderingDoctor?.fullNameAr : detail.orderingDoctor?.fullNameEn}
                {detail.createdAt ? ` · ${new Date(detail.createdAt).toLocaleString(locale === "ar" ? "ar" : "en")}` : ""}
              </p>
              <div>
                <h3 className="text-sm font-medium mb-1">{t("queue.tests")}</h3>
                {(detail.items ?? []).map((item: any) => (
                  <div key={item.id} className="text-sm py-1 border-b border-[var(--line)]">
                    {locale === "ar" ? item.nameAr : item.nameEn}
                    {item.specimenType ? ` · ${item.specimenType}` : ""}
                  </div>
                ))}
              </div>
              {(detail.samples ?? []).length ? (
                <div>
                  <h3 className="text-sm font-medium mb-1">{t("queue.samples")}</h3>
                  {detail.samples.map((s: any) => (
                    <div key={s.id} className="text-sm">
                      {s.specimenType}
                      {s.barcode ? ` · ${s.barcode}` : ""}
                    </div>
                  ))}
                </div>
              ) : null}
              {(detail.results ?? []).length ? (
                <div>
                  <h3 className="text-sm font-medium mb-1">{t("queue.results")}</h3>
                  {detail.results.map((r: any) => (
                    <div key={r.id} className="text-sm py-1">
                      v{r.version}
                      {(r.items ?? []).map((i: any) => (
                        <div key={i.id}>
                          {i.name}: {i.value} {i.unit ?? ""} ({i.flag})
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              ) : null}

              {detail.actionable && canProcess && detail.substate === "NEW" ? (
                <Button disabled={busy === "accept"} onClick={() => run("accept", async () => { await api(`/laboratory/orders/${detail.clinicalOrderId}/accept`, { method: "POST" }); }, t("common.saved"))}>
                  {t("common.accept")}
                </Button>
              ) : null}
              {detail.actionable && canProcess && detail.substate === "ACCEPTED" ? (
                <Button disabled={busy === "sample"} onClick={() => run("sample", async () => { await api(`/laboratory/orders/${detail.clinicalOrderId}/sample`, { method: "POST", body: JSON.stringify({}) }); }, t("common.saved"))}>
                  {t("queue.collectSample")}
                </Button>
              ) : null}
              {detail.actionable && canProcess && detail.substate === "SAMPLE_COLLECTED" ? (
                <Button disabled={busy === "process"} onClick={() => run("process", async () => { await api(`/laboratory/orders/${detail.clinicalOrderId}/process`, { method: "POST" }); }, t("common.saved"))}>
                  {t("queue.process")}
                </Button>
              ) : null}
              {detail.actionable && canProcess && detail.substate === "PROCESSING" ? (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(
                      "results",
                      async () => {
                        await api(`/laboratory/orders/${detail.clinicalOrderId}/results`, {
                          method: "POST",
                          body: JSON.stringify({
                            items: (detail.items ?? []).map((item: any) => ({
                              name: item.nameEn,
                              value: values[item.id] || "",
                              orderItemId: item.id,
                              labTestId: item.labTestId,
                              flag: flags[item.id] || undefined,
                            })),
                          }),
                        });
                      },
                      t("common.saved"),
                    );
                  }}
                >
                  {(detail.items ?? []).map((item: any) => (
                    <div key={item.id} className="grid sm:grid-cols-[1fr_140px] gap-2">
                      <Field label={locale === "ar" ? item.nameAr : item.nameEn} required>
                        <Input value={values[item.id] ?? ""} onChange={(e) => setValues({ ...values, [item.id]: e.target.value })} required />
                      </Field>
                      <Field label={t("queue.flag")}>
                        <Select value={flags[item.id] ?? ""} onChange={(e) => setFlags({ ...flags, [item.id]: e.target.value })}>
                          <option value="">{t("common.select")}</option>
                          <option value="NORMAL">NORMAL</option>
                          <option value="LOW">LOW</option>
                          <option value="HIGH">HIGH</option>
                          <option value="CRITICAL">CRITICAL</option>
                        </Select>
                      </Field>
                    </div>
                  ))}
                  <Button type="submit" disabled={busy === "results"}>{t("queue.enterResults")}</Button>
                </form>
              ) : null}
              {detail.actionable && canVerify && detail.substate === "RESULT_ENTERED" ? (
                <Button disabled={busy === "verify"} onClick={() => run("verify", async () => { await api(`/laboratory/orders/${detail.clinicalOrderId}/verify`, { method: "POST" }); }, t("common.saved"))}>
                  {t("queue.verify")}
                </Button>
              ) : null}
            </>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
