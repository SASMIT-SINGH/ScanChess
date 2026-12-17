import { useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../config';
import type { FenAnalysisResponse } from '../types/analysis';

export interface UseFenAnalysisResult {
  fenAnalysis: FenAnalysisResponse | null;
  analyzedFen: string | null;
  isLoading: boolean;
  error: string | null;
}

export function useFenAnalysis(
  fen: string | null,
  depth: number,
  enabled: boolean,
  maxSecPerPly = 1.0,
): UseFenAnalysisResult {
  const [fenAnalysis, setFenAnalysis] = useState<FenAnalysisResponse | null>(null);
  const [analyzedFen, setAnalyzedFen] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!enabled || !fen) {
      abortRef.current?.abort();
      setFenAnalysis(null);
      setAnalyzedFen(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);

    const timer = window.setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch(`${API_BASE_URL}/api/analyze/fen`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fen, depth, multipv: 3, max_sec_per_ply: maxSecPerPly }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const detail = await res.text();
          throw new Error(detail || `HTTP ${res.status}`);
        }
        const data = (await res.json()) as FenAnalysisResponse;
        if (!controller.signal.aborted) {
          setFenAnalysis(data);
          setAnalyzedFen(fen);
          setIsLoading(false);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Failed to analyze position');
        setIsLoading(false);
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [fen, depth, enabled, maxSecPerPly]);

  return { fenAnalysis, analyzedFen, isLoading, error };
}
