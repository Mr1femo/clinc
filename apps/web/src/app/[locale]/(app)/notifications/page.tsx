"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api } from "@/lib/api";
import { Button, Card } from "@/components/ui/ui";

export default function NotificationsPage() {
  const t = useTranslations();
  const locale = useLocale();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await api("/notifications"));
    } catch (e: any) {
      setError(e?.message || t("common.error"));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{t("nav.notifications")}</h1>
        <Button type="button" variant="outline" onClick={() => load()} disabled={loading}>
          {loading ? t("common.loading") : t("common.retry")}
        </Button>
      </div>
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <p>{error}</p>
          <Button type="button" variant="outline" className="mt-2" onClick={() => load()}>
            {t("common.retry")}
          </Button>
        </div>
      ) : null}
      {loading && !rows.length ? <p className="text-sm text-[var(--muted)]">{t("common.loading")}</p> : null}
      {!loading && !error && !rows.length ? (
        <p className="text-sm text-[var(--muted)]">{t("common.empty")}</p>
      ) : null}
      {rows.map((n) => (
        <Card key={n.id} className="flex flex-wrap justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="font-medium">{locale === "ar" ? n.titleAr : n.titleEn}</div>
            <div className="text-sm text-[var(--muted)]">{locale === "ar" ? n.bodyAr : n.bodyEn}</div>
            <div className="text-xs text-[var(--muted)]">{new Date(n.createdAt).toLocaleString()}</div>
          </div>
          {!n.readAt ? (
            <Button
              variant="outline"
              onClick={async () => {
                await api(`/notifications/${n.id}/read`, { method: "POST" });
                load();
              }}
            >
              {t("common.markRead")}
            </Button>
          ) : null}
        </Card>
      ))}
    </div>
  );
}
