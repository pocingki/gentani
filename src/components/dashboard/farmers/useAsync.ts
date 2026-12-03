"use client";

import { useCallback, useEffect, useState } from "react";
import type { ServiceResult } from "@/features/ipit/dashboard/types";

/**
 * Memuat data layanan. `result` mempertahankan hasil terakhir selagi memuat ulang (null hanya pada pemuatan pertama).
 * `deps` harus berisi nilai yang dapat diserialisasi (primitif/objek polos); perubahannya memicu muat ulang.
 */
export function useAsyncResult<T>(load: () => Promise<ServiceResult<T>>, deps: unknown[]) {
  const [tick, setTick] = useState(0);
  const key = JSON.stringify(deps) + ":" + tick;
  const [state, setState] = useState<{ key: string; result: ServiceResult<T> } | null>(null);
  const [last, setLast] = useState<ServiceResult<T> | null>(null);

  useEffect(() => {
    let cancelled = false;
    load().then((result) => {
      if (cancelled) return;
      setState({ key, result });
      setLast(result);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const loading = state?.key !== key;
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { result: loading || !state ? last : state.result, loading, reload };
}
