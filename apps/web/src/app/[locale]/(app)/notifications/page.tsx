"use client";

import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { api } from "@/lib/api";
import { Button, Card } from "@/components/ui/ui";

export default function NotificationsPage() {
  const locale = useLocale();
  const [rows, setRows] = useState<any[]>([]);
  async function load() {
    setRows(await api("/notifications"));
  }
  useEffect(() => { load(); }, []);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Notifications</h1>
      {rows.map((n) => (
        <Card key={n.id} className="flex justify-between">
          <div>
            <div className="font-medium">{locale === "ar" ? n.titleAr : n.titleEn}</div>
            <div className="text-sm text-[var(--muted)]">{locale === "ar" ? n.bodyAr : n.bodyEn}</div>
            <div className="text-xs">{new Date(n.createdAt).toLocaleString()}</div>
          </div>
          {!n.readAt ? (
            <Button variant="outline" onClick={async () => { await api(`/notifications/${n.id}/read`, { method: "POST" }); load(); }}>Mark read</Button>
          ) : null}
        </Card>
      ))}
    </div>
  );
}
