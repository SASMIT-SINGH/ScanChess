import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CLASSIFICATION_META, type MoveClassification, type PlyAnalysis } from '../types/analysis';

interface EvalGraphProps {
  analysisByPly: Map<number, PlyAnalysis>;
  totalPlies: number;
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

interface ChartPoint {
  ply: number;
  win_pct: number;
  eval: string;
  moveLabel: string;
  classification?: MoveClassification;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
}

const GraphTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  const meta = pt.classification ? CLASSIFICATION_META[pt.classification] : null;

  return (
    <div className="rounded-md border border-[#3a3833] bg-[#161512]/95 px-2.5 py-1.5 text-xs shadow-lg">
      <div className="flex items-center justify-between gap-3">
        <span className="font-bold text-[#f0eee9]">{pt.moveLabel}</span>
        <span className="font-mono font-bold text-[#e8e6e3]">{pt.eval}</span>
      </div>
      {meta ? (
        <div className="mt-0.5 flex items-center gap-1.5" style={{ color: meta.color }}>
          <span className="font-bold">{meta.badge}</span>
          <span className="font-medium">{meta.label}</span>
        </div>
      ) : null}
    </div>
  );
};

export const EvalGraph: React.FC<EvalGraphProps> = React.memo(
  ({ analysisByPly, totalPlies, currentPly, onSelectPly }) => {
    const data = useMemo<ChartPoint[]>(() => {
      const points: ChartPoint[] = [];
      for (let ply = 0; ply <= totalPlies; ply += 1) {
        const item = analysisByPly.get(ply);
        if (!item) continue;
        const moveNum = Math.ceil(ply / 2);
        const turn = item.turn ?? (ply % 2 === 1 ? 'white' : 'black');
        const moveLabel =
          ply === 0
            ? 'Start'
            : `${moveNum}${turn === 'white' ? '.' : '...'} ${item.move_san ?? ''}`;

        points.push({
          ply,
          win_pct: item.win_pct,
          eval: item.eval,
          moveLabel,
          classification: item.classification,
        });
      }
      return points;
    }, [analysisByPly, totalPlies]);

    const gradientOffset = useMemo(() => {
      if (data.length === 0) return 0.5;
      const maxVal = Math.max(50, ...data.map((d) => d.win_pct));
      const minVal = Math.min(50, ...data.map((d) => d.win_pct));
      if (maxVal === minVal) return 0.5;
      return Math.max(0, Math.min(1, (maxVal - 50) / (maxVal - minVal)));
    }, [data]);

    if (data.length < 2) {
      return (
        <div className="flex h-24 items-center justify-center rounded-md border border-[#2c2a26] bg-[#1a1916] text-xs text-[#7c7a74]">
          Evaluation graph will appear as moves are analyzed...
        </div>
      );
    }

    return (
      <div className="h-24 w-full rounded-md border border-[#2e2c27] bg-[#181714] px-1 pt-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data}
            margin={{ top: 4, right: 4, left: 4, bottom: 2 }}
            onClick={(state) => {
              const rawIdx = state?.activeTooltipIndex;
              if (rawIdx !== undefined && rawIdx !== null) {
                const idx = Number(rawIdx);
                if (!Number.isNaN(idx) && data[idx]) {
                  onSelectPly(data[idx].ply);
                }
              }
            }}
          >
            <defs>
              <linearGradient id="evalSplitFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset={0} stopColor="#f0eee9" stopOpacity={0.85} />
                <stop offset={gradientOffset} stopColor="#f0eee9" stopOpacity={0.45} />
                <stop offset={gradientOffset} stopColor="#3c3934" stopOpacity={0.65} />
                <stop offset={1} stopColor="#272521" stopOpacity={0.95} />
              </linearGradient>
            </defs>

            <XAxis dataKey="ply" hide />
            <YAxis domain={[0, 100]} hide />
            <ReferenceLine y={50} stroke="#5a574f" strokeDasharray="3 3" />
            <ReferenceLine
              x={currentPly}
              stroke="#81b64c"
              strokeWidth={2}
              ifOverflow="extendDomain"
            />
            <Tooltip content={<GraphTooltip />} cursor={{ stroke: '#9b9a97', strokeWidth: 1 }} />
            <Area
              type="monotone"
              dataKey="win_pct"
              baseValue={50}
              stroke="#c9c6be"
              strokeWidth={1.5}
              fill="url(#evalSplitFill)"
              isAnimationActive={false}
              activeDot={{ r: 4, fill: '#81b64c', stroke: '#161512', strokeWidth: 1.5 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    );
  },
);

EvalGraph.displayName = 'EvalGraph';
