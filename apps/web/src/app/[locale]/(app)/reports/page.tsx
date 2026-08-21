"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/features/auth/auth-provider";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/ui";

export default function ReportsPage() {
  const t = useTranslations();
  const { hasRole } = useAuth();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    const path = hasRole("ACCOUNTANT") && !hasRole("CENTER_ADMIN", "SUPER_ADMIN", "MANAGER")
      ? "/reports/financial"
      : "/reports/admin";
    api<any>(path).then(setData).catch((e) => setData({ error: e.message }));
  }, [hasRole]);
  if (!data) return <p>{t("common.loading")}</p>;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{t("nav.reports")}</h1>
      <div className="grid md:grid-cols-4 gap-3">
        {Object.entries(data).map(([k, v]) => (
          <Card key={k}>
            <div className="text-xs text-[var(--muted)]">{k}</div>
            <div className="text-xl font-semibold">{typeof v === "object" ? JSON.stringify(v) : String(v)}</div>
          </Card>
        ))}
      </div>
    </div>
  );
}
