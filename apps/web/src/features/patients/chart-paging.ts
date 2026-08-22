"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

export type ChartPageState<T = any> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  error: string | null;
  /** false = still showing GET /patients/:id preview only */
  synced: boolean;
};

/**
 * Seeds from patient preview for first paint, then syncs/pages via /patients/:id/chart/*.
 */
export function useChartResource<T extends { id: string }>(
  patientId: string,
  chartPath: string,
  preview: T[] | undefined,
  pageSize = 20,
) {
  const [items, setItems] = useState<T[]>(preview ?? []);
  const [total, setTotal] = useState(preview?.length ?? 0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [synced, setSynced] = useState(false);
  const syncedRef = useRef(false);
  const pageRef = useRef(0);

  useEffect(() => {
    syncedRef.current = false;
    pageRef.current = 0;
    setSynced(false);
    setPage(0);
    setItems(preview ?? []);
    setTotal(preview?.length ?? 0);
    setError(null);
    setLoading(false);
  }, [patientId, chartPath, pageSize]);

  // Re-seed preview when patient payload refreshes and we have not synced yet
  useEffect(() => {
    if (syncedRef.current) return;
    setItems(preview ?? []);
    setTotal(preview?.length ?? 0);
  }, [preview]);

  const fetchPage = useCallback(
    async (targetPage: number, append: boolean) => {
      if (!patientId || !chartPath) return;
      setLoading(true);
      setError(null);
      try {
        const res = await api<{ items: T[]; total: number; page: number; pageSize: number }>(
          `/patients/${patientId}/chart/${chartPath}?page=${targetPage}&pageSize=${pageSize}`,
        );
        const incoming = res.items ?? [];
        setItems((prev) =>
          append ? [...prev, ...incoming.filter((row) => !prev.some((x) => x.id === row.id))] : incoming,
        );
        setTotal(Number(res.total ?? incoming.length));
        setPage(res.page ?? targetPage);
        pageRef.current = res.page ?? targetPage;
        setSynced(true);
        syncedRef.current = true;
      } catch (e: any) {
        setError(e?.message || "error");
      } finally {
        setLoading(false);
      }
    },
    [patientId, chartPath, pageSize],
  );

  const ensureSynced = useCallback(async () => {
    if (!patientId || syncedRef.current) return;
    await fetchPage(1, false);
  }, [patientId, fetchPage]);

  const loadMore = useCallback(async () => {
    if (!patientId) return;
    if (!syncedRef.current) {
      await fetchPage(1, false);
      return;
    }
    await fetchPage(pageRef.current + 1, true);
  }, [patientId, fetchPage]);

  const retry = useCallback(async () => {
    await fetchPage(syncedRef.current ? Math.max(1, pageRef.current) : 1, false);
  }, [fetchPage]);

  const hasMore = synced ? items.length < total : true;

  return {
    items,
    total,
    page,
    pageSize,
    loading,
    error,
    synced,
    ensureSynced,
    loadMore,
    retry,
    hasMore,
  };
}
