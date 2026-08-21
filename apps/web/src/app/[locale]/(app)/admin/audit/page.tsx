"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Card } from "@/components/ui/ui";

export default function AuditPage() {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => {
    api<any[]>("/audit-logs").then(setRows).catch(() => setRows([]));
  }, []);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Audit log</h1>
      <Card>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[var(--muted)] text-start">
              <th className="py-2">Time</th>
              <th>User</th>
              <th>Action</th>
              <th>Entity</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-[var(--line)]">
                <td className="py-2">{new Date(r.occurredAt).toLocaleString()}</td>
                <td>{r.user?.fullNameEn ?? "system"}</td>
                <td>{r.action}</td>
                <td>{r.entity} {r.entityId.slice(0, 8)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
