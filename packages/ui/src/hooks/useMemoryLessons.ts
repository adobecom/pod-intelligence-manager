import { useCallback, useEffect, useRef, useState } from "react";
import {
  getProjectMemoryLessons,
  type MemoryLessonFilters,
  type MemoryLessonList,
} from "../services/api";

export interface MemoryLessonsState {
  data: MemoryLessonList | null;
  error: string | null;
  loading: boolean;
  lastLoadedAt: Date | null;
  refresh: () => void;
}

/** Polls the read-only lessons endpoint so newly stored lessons appear without a reload. */
export function useMemoryLessons(
  projectId: string | undefined,
  filters: MemoryLessonFilters,
  intervalMs: number,
): MemoryLessonsState {
  const [data, setData] = useState<MemoryLessonList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null);
  const requestSeq = useRef(0);
  const { plane, status, resource } = filters;

  const load = useCallback(async () => {
    if (!projectId) return;
    const seq = ++requestSeq.current;
    try {
      const result = await getProjectMemoryLessons(projectId, { plane, status, resource });
      if (seq !== requestSeq.current) return;
      if (result === null) {
        setError("Project or lessons endpoint not found");
      } else {
        setData(result);
        setError(null);
        setLastLoadedAt(new Date());
      }
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(err instanceof Error ? err.message : "Failed to load lessons");
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [projectId, plane, status, resource]);

  useEffect(() => {
    setLoading(true);
    void load();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      requestSeq.current++;
    };
  }, [load, intervalMs]);

  return { data, error, loading, lastLoadedAt, refresh: () => void load() };
}
