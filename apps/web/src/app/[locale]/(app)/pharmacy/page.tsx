"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api } from "@/lib/api";
import { Badge, Button, Card, Field, Input, Select, statusTone } from "@/components/ui/ui";
import { useAuth } from "@/features/auth/auth-provider";

function Empty({ text }: { text: string }) {
  return <p className="text-sm text-[var(--muted)]">{text}</p>;
}

export default function PharmacyPage() {
  const t = useTranslations();
  const locale = useLocale();
  const { has } = useAuth();
  const [tab, setTab] = useState<"queue" | "inventory">("queue");
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [q, setQ] = useState("");
  const [substate, setSubstate] = useState("");
  const [priority, setPriority] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<any>(null);
  const [lines, setLines] = useState<Record<string, { lotId: string; quantity: string }>>({});
  const [inventory, setInventory] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");

  const canDispense = has("pharmacy:dispense");
  const canInventory = has("pharmacy:inventory");

  async function loadQueue() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (q.trim()) params.set("q", q.trim());
      if (substate) params.set("substate", substate);
      if (priority) params.set("priority", priority);
      const data = await api<any>(`/pharmacy/queue?${params.toString()}`);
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
    const row = await api<any>(`/pharmacy/orders/${id}`);
    setDetail(row);
    const next: Record<string, { lotId: string; quantity: string }> = {};
    for (const item of row.items ?? []) {
      next[item.id] = { lotId: "", quantity: item.remainingQuantity > 0 ? String(item.remainingQuantity) : "" };
    }
    setLines(next);
  }

  async function loadInventory() {
    if (!canInventory) return;
    setInventory(await api<any[]>("/pharmacy/inventory"));
  }

  useEffect(() => {
    if (tab === "queue") loadQueue();
    if (tab === "inventory") loadInventory().catch((e) => setError(e.message || t("common.error")));
  }, [page, substate, priority, tab]);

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
      if (tab === "queue") await loadQueue();
      if (tab === "inventory") await loadInventory();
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
  const remainingItems = useMemo(
    () => (detail?.items ?? []).filter((item: any) => item.remainingQuantity > 0),
    [detail],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{t("queue.pharmacy")}</h1>
        <div className="flex gap-2">
          <Button variant={tab === "queue" ? "primary" : "outline"} onClick={() => setTab("queue")}>
            {t("queue.queueTab")}
          </Button>
          {canInventory ? (
            <Button variant={tab === "inventory" ? "primary" : "outline"} onClick={() => setTab("inventory")}>
              {t("queue.inventory")}
            </Button>
          ) : null}
        </div>
      </div>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}

      {tab === "inventory" ? (
        <Card className="space-y-3">
          {inventory.length === 0 ? <Empty text={t("common.empty")} /> : null}
          {inventory.map((m) => (
            <div key={m.id} className="border-b border-[var(--line)] py-2">
              <div className="font-medium">{locale === "ar" ? m.nameAr : m.nameEn}</div>
              <div className="text-xs text-[var(--muted)]">{m.code}</div>
              {(m.lots ?? []).map((l: any) => (
                <div key={l.id} className="text-sm">
                  {l.batchNumber} · {l.quantity} · {new Date(l.expiryDate).toLocaleDateString(locale === "ar" ? "ar" : "en")}
                </div>
              ))}
            </div>
          ))}
        </Card>
      ) : (
        <>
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
                  {["PENDING_PHARMACY", "PROCESSING", "PARTIALLY_DISPENSED", "FULLY_DISPENSED"].map((s) => (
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
                      {detail.patient?.dateOfBirth ? new Date(detail.patient.dateOfBirth).toLocaleDateString(locale === "ar" ? "ar" : "en") : ""}
                      {detail.patient?.gender ? ` · ${t(`patient.${String(detail.patient.gender).toLowerCase()}` as any)}` : ""}
                    </p>
                  </div>
                  {(detail.patient?.allergies ?? []).length ? (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                      {t("queue.allergyAlert")}: {detail.patient.allergies.map((a: any) => a.substance).join(", ")}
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
                    <h3 className="mb-1 text-sm font-medium">{t("queue.medications")}</h3>
                    {(detail.items ?? []).map((item: any) => (
                      <div key={item.id} className="border-b border-[var(--line)] py-1 text-sm">
                        {locale === "ar" ? item.nameAr : item.nameEn}
                        {item.dosage ? ` · ${item.dosage}` : ""}
                        {item.frequency ? ` · ${item.frequency}` : ""}
                        {item.duration ? ` · ${item.duration}` : ""}
                        {` · ${item.quantityDispensed}/${item.quantity}`}
                      </div>
                    ))}
                  </div>
                  {(detail.dispenses ?? []).length ? (
                    <div>
                      <h3 className="mb-1 text-sm font-medium">{t("queue.dispenseHistory")}</h3>
                      {detail.dispenses.map((d: any) => (
                        <div key={d.id} className="text-sm">
                          {new Date(d.createdAt).toLocaleString(locale === "ar" ? "ar" : "en")}
                          {(d.items ?? []).map((line: any) => (
                            <div key={line.id} className="text-[var(--muted)]">
                              {line.lot?.batchNumber} · {line.quantity}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {detail.actionable && canDispense && detail.substate === "PENDING_PHARMACY" ? (
                    <Button
                      disabled={busy === "process"}
                      onClick={() =>
                        run("process", async () => {
                          await api(`/pharmacy/orders/${detail.clinicalOrderId}/process`, { method: "POST" });
                        }, t("common.saved"))
                      }
                    >
                      {t("queue.startProcessing")}
                    </Button>
                  ) : null}

                  {detail.actionable && canDispense && ["PROCESSING", "PARTIALLY_DISPENSED"].includes(detail.substate) ? (
                    <form
                      className="space-y-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const payload = remainingItems
                          .map((item: any) => ({
                            pharmacyOrderItemId: item.id,
                            lotId: lines[item.id]?.lotId,
                            quantity: Number(lines[item.id]?.quantity),
                          }))
                          .filter((line: any) => line.lotId && line.quantity > 0);
                        if (!payload.length) return;
                        if (!window.confirm(t("queue.confirmDispense"))) return;
                        run(
                          "dispense",
                          async () => {
                            await api(`/pharmacy/orders/${detail.clinicalOrderId}/dispense`, {
                              method: "POST",
                              body: JSON.stringify({ items: payload }),
                            });
                          },
                          t("common.saved"),
                        );
                      }}
                    >
                      {remainingItems.map((item: any) => {
                        const lots = (detail.availableLots ?? []).filter(
                          (lot: any) => lot.medicationId === item.medicationId && !lot.expired && lot.quantity > 0,
                        );
                        return (
                          <div key={item.id} className="grid gap-2 rounded-2xl border border-line p-3 sm:grid-cols-2">
                            <div className="sm:col-span-2 text-sm font-medium">
                              {locale === "ar" ? item.nameAr : item.nameEn} · {t("queue.remaining")} {item.remainingQuantity}
                            </div>
                            <Field label={t("queue.selectLot")} required>
                              <Select
                                value={lines[item.id]?.lotId ?? ""}
                                onChange={(e) =>
                                  setLines((cur) => ({ ...cur, [item.id]: { ...cur[item.id], lotId: e.target.value } }))
                                }
                                required
                              >
                                <option value="">{t("common.select")}</option>
                                {lots.map((lot: any) => (
                                  <option key={lot.id} value={lot.id}>
                                    {lot.batchNumber} · {t("queue.available")} {lot.quantity} ·{" "}
                                    {new Date(lot.expiryDate).toLocaleDateString(locale === "ar" ? "ar" : "en")}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <Field label={t("encounter.quantity")} required>
                              <Input
                                value={lines[item.id]?.quantity ?? ""}
                                onChange={(e) =>
                                  setLines((cur) => ({ ...cur, [item.id]: { ...cur[item.id], quantity: e.target.value } }))
                                }
                                required
                              />
                            </Field>
                          </div>
                        );
                      })}
                      <Button type="submit" disabled={busy === "dispense" || remainingItems.length === 0}>
                        {t("queue.dispense")}
                      </Button>
                    </form>
                  ) : null}
                </>
              ) : null}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
