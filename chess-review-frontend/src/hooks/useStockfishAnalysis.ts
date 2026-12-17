import { useCallback, useEffect, useRef, useState } from 'react';
import { WS_BASE_URL } from '../config';
import {
  getAnalysisModeConfig,
  type AnalysisMode,
  type AnalysisStatus,
  type PlyAnalysis,
  type SummaryMessage,
  type WsAnalysisMessage,
} from '../types/analysis';

export interface AnalysisProgress {
  completed: number;
  total: number;
}

export interface UseStockfishAnalysisResult {
  status: AnalysisStatus;
  progress: AnalysisProgress;
  currentMode: AnalysisMode;
  currentDepth: number;
  setMode: (mode: AnalysisMode) => void;
  analysisByPly: Map<number, PlyAnalysis>;
  summary: SummaryMessage | null;
  error: string | null;
  startAnalysis: (pgn: string, modeOverride?: AnalysisMode) => void;
  cancelAnalysis: () => void;
}

export function useStockfishAnalysis(initialMode: AnalysisMode = 'fast'): UseStockfishAnalysisResult {
  const [status, setStatus] = useState<AnalysisStatus>('idle');
  const [progress, setProgress] = useState<AnalysisProgress>({ completed: 0, total: 0 });
  const [currentMode, setMode] = useState<AnalysisMode>(initialMode);
  const currentDepth = getAnalysisModeConfig(currentMode).depth;
  const [analysisByPly, setAnalysisByPly] = useState<Map<number, PlyAnalysis>>(() => new Map());
  const [summary, setSummary] = useState<SummaryMessage | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);
  const statusRef = useRef<AnalysisStatus>('idle');
  statusRef.current = status;

  const closeSocket = useCallback(() => {
    activeRequestIdRef.current = null;
    const sock = wsRef.current;
    wsRef.current = null;
    if (!sock) return;

    sock.onmessage = null;
    sock.onerror = null;
    sock.onclose = null;

    if (sock.readyState === WebSocket.OPEN) {
      try {
        sock.close(1000, 'Cancelled by client');
      } catch {
        // Ignore socket close errors
      }
    } else if (sock.readyState === WebSocket.CONNECTING) {
      // Wait for open before closing to avoid browser "closed before established" warnings.
      sock.onopen = () => {
        try {
          sock.close(1000, 'Cancelled by client');
        } catch {
          // Ignore socket close errors
        }
      };
    }
  }, []);

  const cancelAnalysis = useCallback(() => {
    closeSocket();
    setStatus('idle');
    setError(null);
  }, [closeSocket]);

  const startAnalysis = useCallback(
    (pgn: string, modeOverride?: AnalysisMode) => {
      closeSocket();

      const trimmedPgn = pgn.trim();
      if (!trimmedPgn) {
        setStatus('idle');
        setProgress({ completed: 0, total: 0 });
        setAnalysisByPly(new Map());
        setSummary(null);
        setError(null);
        return;
      }

      const modeToUse = modeOverride ?? currentMode;
      const modeConfig = getAnalysisModeConfig(modeToUse);
      const requestId = crypto.randomUUID();
      activeRequestIdRef.current = requestId;

      setStatus('analyzing');
      setProgress({ completed: 0, total: 0 });
      setAnalysisByPly(new Map());
      setSummary(null);
      setError(null);

      let ws: WebSocket;
      try {
        ws = new WebSocket(`${WS_BASE_URL}/ws/analyze`);
      } catch (err) {
        setStatus('error');
        setError(err instanceof Error ? err.message : 'Unable to open WebSocket connection');
        return;
      }

      wsRef.current = ws;

      ws.onopen = () => {
        if (activeRequestIdRef.current !== requestId) {
          ws.close();
          return;
        }
        ws.send(
          JSON.stringify({
            pgn: trimmedPgn,
            mode: modeConfig.id,
            depth: modeConfig.depth,
            max_sec_per_ply: modeConfig.maxSecPerPly,
            multipv: 1,
            request_id: requestId,
          }),
        );
      };

      ws.onmessage = (event: MessageEvent<string>) => {
        if (activeRequestIdRef.current !== requestId) return;

        let msg: WsAnalysisMessage;
        try {
          msg = JSON.parse(event.data) as WsAnalysisMessage;
        } catch {
          return;
        }

        if (msg.request_id !== activeRequestIdRef.current) {
          return;
        }

        switch (msg.type) {
          case 'started':
            setProgress({ completed: 0, total: msg.total_plies });
            break;
          case 'ply':
            setAnalysisByPly((prev) => {
              const next = new Map(prev);
              next.set(msg.ply, msg);
              return next;
            });
            setProgress({ completed: msg.ply, total: msg.total_plies });
            break;
          case 'summary':
            if (import.meta.env.DEV) {
              console.log('[Stockfish Summary]', msg);
            }
            setSummary(msg);
            setStatus('done');
            activeRequestIdRef.current = null;
            if (ws.readyState === WebSocket.OPEN) {
              ws.close(1000, 'Completed');
            }
            break;
          case 'error':
            setError(msg.message || 'Analysis failed');
            setStatus('error');
            activeRequestIdRef.current = null;
            break;
        }
      };

      ws.onerror = () => {
        if (activeRequestIdRef.current !== requestId) return;
        setError('Could not connect to Stockfish backend. Ensure the FastAPI server is running.');
        setStatus('error');
        activeRequestIdRef.current = null;
      };

      ws.onclose = () => {
        if (activeRequestIdRef.current !== requestId) return;
        if (statusRef.current === 'analyzing') {
          setError('Analysis connection closed unexpectedly.');
          setStatus('error');
        }
        activeRequestIdRef.current = null;
      };
    },
    [closeSocket, currentMode],
  );

  useEffect(() => {
    return () => {
      closeSocket();
    };
  }, [closeSocket]);

  return {
    status,
    progress,
    currentMode,
    currentDepth,
    setMode,
    analysisByPly,
    summary,
    error,
    startAnalysis,
    cancelAnalysis,
  };
}
