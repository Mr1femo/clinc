"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api } from "@/lib/api";
import { useAuth } from "@/features/auth/auth-provider";
import { Badge, Button, Card, Field, Select, statusTone } from "@/components/ui/ui";

type InvoiceFilter = "" | "OUTSTANDING" | "PARTIALLY_PAID" | "PAID" | "VOID" | "ISSUED";

const PAGE_SIZE = 20;

export default function BillingPage() {
  const t = useTranslations();
  const locale = useLocale();
  const { has } = useAuth();
  const canPay = has("payment:manage");
  const canManage = has("billing:manage");

  const [invoices, setInvoices] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<InvoiceFilter>("OUTSTANDING");
  const [patients, setPatients] = useState<any[]>([]);
  const [prices, setPrices] = useState<any[]>([]);
  const [form, setForm] = useState({ patientId: "", priceId: "" });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadPage = useCallback(
    async (targetPage: number, append: boolean, statusFilter: InvoiceFilter) => {
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError("");
      }
      try {
        const qs = new URLSearchParams({
          page: String(targetPage),
          pageSize: String(PAGE_SIZE),
        });
        if (statusFilter) qs.set("status", statusFilter);
        const inv = await api<{ items: any[]; total: number; page: number; pageSize: number }>(
          `/billing/invoices?${qs.toString()}`,
        );
        const items = inv.items ?? [];
        setTotal(Number(inv.total ?? items.length));
        setPage(inv.page ?? targetPage);
        setInvoices((prev) => (append ? [...prev, ...items.filter((i) => !prev.some((p) => p.id === i.id))] : items));
      } catch (e: any) {
        setError(e?.message || t("common.error"));
        if (!append) setInvoices([]);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (canManage) {
      Promise.all([
        api<{ items: any[] }>("/patients?pageSize=100").catch(() => ({ items: [] })),
        api<any[]>("/billing/price-list").catch(() => []),
      ]).then(([pts, priceList]) => {
        setPatients(pts.items ?? []);
        setPrices(priceList);
      });
    }
  }, [canManage]);

  useEffect(() => {
    void loadPage(1, false, filter);
  }, [filter, loadPage]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setNotice("");
    setError("");
    const price = prices.find((p) => p.id === form.priceId);
    if (!price) return;
    try {
      await api("/billing/invoices", {
        method: "POST",
        body: JSON.stringify({
          patientId: form.patientId,
          items: [
            {
              description: locale === "ar" ? price.nameAr || price.nameEn : price.nameEn,
              unitPrice: Number(price.amount),
              quantity: 1,
            },
          ],
        }),
      });
      setNotice(t("billing.issuedSuccess"));
      setForm({ patientId: "", priceId: "" });
      await loadPage(1, false, filter);
    } catch (err: any) {
      setError(err?.message || t("common.error"));
    }
  }

  async function payBalance(inv: any) {
    setBusyId(inv.id);
    setNotice("");
    setError("");
    try {
      const balance = Number(inv.total) - Number(inv.paid);
      await api(`/billing/invoices/${inv.id}/payments`, {
        method: "POST",
        body: JSON.stringify({ amount: balance, method: "CASH" }),
      });
      setNotice(t("billing.paidSuccess"));
      await loadPage(1, false, filter);
    } catch (err: any) {
      setError(err?.message || t("common.error"));
    } finally {
      setBusyId(null);
    }
  }

  async function voidInvoice(inv: any) {
    if (!window.confirm(t("billing.voidConfirm"))) return;
    setBusyId(inv.id);
    setNotice("");
    setError("");
    try {
      await api(`/billing/invoices/${inv.id}/void`, { method: "POST", body: "{}" });
      setNotice(t("billing.voidSuccess"));
      await loadPage(1, false, filter);
    } catch (err: any) {
      setError(err?.message || t("common.error"));
    } finally {
      setBusyId(null);
    }
  }

  const hasMore = invoices.length < total;
  const patientLabel = (p: any) => (locale === "ar" ? p.fullNameAr : p.fullNameEn);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-xl font-semibold">{t("billing.title")}</h1>
        <Field label={t("billing.filter")}>
          <Select
            value={filter}
            onChange={(e) => setFilter(e.target.value as InvoiceFilter)}
            className="min-w-[12rem]"
          >
            <option value="OUTSTANDING">{t("billing.filterOutstanding")}</option>
            <option value="">{t("billing.filterAll")}</option>
            <option value="ISSUED">{t("status.ISSUED")}</option>
            <option value="PARTIALLY_PAID">{t("status.PARTIALLY_PAID")}</option>
            <option value="PAID">{t("status.PAID")}</option>
            <option value="VOID">{t("status.VOID")}</option>
          </Select>
        </Field>
      </div>

      {notice ? (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>
      ) : null}
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <p>{error}</p>
          <Button type="button" variant="outline" className="mt-2" onClick={() => loadPage(1, false, filter)}>
            {t("common.retry")}
          </Button>
        </div>
      ) : null}

      {canManage ? (
        <Card>
          <form className="grid gap-2 md:grid-cols-3" onSubmit={create}>
            <Field label={t("common.patient")}>
              <Select
                value={form.patientId}
                onChange={(e) => setForm({ ...form, patientId: e.target.value })}
                required
              >
                <option value="" />
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {patientLabel(p)} · {p.mrn}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("billing.item")}>
              <Select value={form.priceId} onChange={(e) => setForm({ ...form, priceId: e.target.value })} required>
                <option value="" />
                {prices.map((p) => (
                  <option key={p.id} value={p.id}>
                    {locale === "ar" ? p.nameAr || p.nameEn : p.nameEn} · {p.amount}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex items-end">
              <Button type="submit">{t("billing.issue")}</Button>
            </div>
          </form>
        </Card>
      ) : null}

      {loading && !invoices.length ? <p className="text-sm text-[var(--muted)]">{t("common.loading")}</p> : null}
      {!loading && !error && !invoices.length ? (
        <p className="text-sm text-[var(--muted)]">{t("billing.empty")}</p>
      ) : null}

      <div className="space-y-3">
        {invoices.map((inv) => {
          const balance = Number(inv.total) - Number(inv.paid);
          const payable = canPay && inv.status !== "PAID" && inv.status !== "VOID" && inv.status !== "DRAFT" && balance > 0;
          const voidable =
            canManage && inv.status !== "VOID" && inv.status !== "PAID";
          return (
            <Card key={inv.id} className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="font-medium">{inv.invoiceNumber}</div>
                <div className="text-sm text-[var(--muted)]">
                  {locale === "ar" ? inv.patient?.fullNameAr : inv.patient?.fullNameEn} · {inv.patient?.mrn}
                </div>
                <div className="text-sm">
                  {t("billing.total")}: {Number(inv.total).toFixed(2)} · {t("billing.paid")}:{" "}
                  {Number(inv.paid).toFixed(2)}
                  {balance > 0 && inv.status !== "VOID" ? (
                    <>
                      {" "}
                      · {t("billing.balance")}: {balance.toFixed(2)}
                    </>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={statusTone(inv.status)}>{t(`status.${inv.status}` as any)}</Badge>
                {payable ? (
                  <Button
                    variant="outline"
                    disabled={busyId === inv.id}
                    onClick={() => payBalance(inv)}
                  >
                    {busyId === inv.id ? t("common.saving") : t("billing.pay")}
                  </Button>
                ) : null}
                {voidable ? (
                  <Button
                    variant="ghost"
                    disabled={busyId === inv.id}
                    onClick={() => voidInvoice(inv)}
                  >
                    {t("billing.void")}
                  </Button>
                ) : null}
              </div>
            </Card>
          );
        })}
      </div>

      {total > 0 ? (
        <p className="text-xs text-[var(--muted)]">
          {t("billing.showingOf", { shown: invoices.length, total })}
        </p>
      ) : null}

      {hasMore ? (
        <div className="flex justify-center">
          <Button
            type="button"
            variant="outline"
            disabled={loadingMore}
            onClick={() => loadPage(page + 1, true, filter)}
          >
            {loadingMore ? t("common.loading") : t("common.loadMore")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
