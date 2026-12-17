import { CLASSIFICATION_META, type PlyAnalysis } from '../types/analysis';

function movePrefix(ply: number, turn: 'white' | 'black'): string {
  const moveNum = Math.ceil(ply / 2);
  return turn === 'white' ? `${moveNum}. ` : `${moveNum}... `;
}

export function generateCoachCommentary(plyData: PlyAnalysis | undefined): string {
  if (!plyData || plyData.ply === 0) {
    return 'Starting position. Step through the moves, click the evaluation graph, or press Start Review to inspect key moments.';
  }

  const san = plyData.move_san ?? 'This move';
  const cls = plyData.classification ?? 'good';
  const meta = CLASSIFICATION_META[cls];
  const turn = plyData.turn ?? (plyData.ply % 2 === 1 ? 'white' : 'black');
  const prefix = movePrefix(plyData.ply, turn);
  const piece = plyData.piece_moved ?? 'piece';
  const bestSan = plyData.best_move_before_san;
  const bestLine = (plyData.best_line_before_san ?? []).slice(0, 3).join(' ');
  const evalStr = plyData.eval;
  const loss = plyData.win_pct_loss ?? 0;

  if (cls === 'book') {
    return plyData.opening_name
      ? `${prefix}${san} follows standard opening theory in the ${plyData.opening_name}.`
      : `${prefix}${san} is a recognized opening book move.`;
  }

  if (cls === 'forced') {
    return `${prefix}${san} is the only legal move available in this position (${evalStr}).`;
  }

  if (cls === 'brilliant') {
    const captureOrCheck = plyData.is_check
      ? ' delivering check while sacrificing material'
      : plyData.is_capture
        ? ' sacrificing into a tactical capture'
        : ' offering a sound piece sacrifice';
    return `${prefix}${san} is Brilliant!! A bold ${piece} move${captureOrCheck}, keeping strong momentum (${evalStr}).`;
  }

  if (cls === 'great') {
    return `${prefix}${san} is a Great move! In a sharp position, it is the only move that maintains control (${evalStr}).`;
  }

  if (cls === 'best' || cls === 'excellent' || cls === 'good') {
    const details: string[] = [];
    if (plyData.is_castle) details.push('getting the king to safety');
    else if (plyData.is_capture) details.push('winning material or simplifying');
    else if (plyData.is_check) details.push('forcing the king to respond');
    else details.push(`activating the ${piece}`);

    const qualifier =
      cls === 'best'
        ? 'the top engine choice'
        : cls === 'excellent'
          ? 'an accurate continuation'
          : 'a solid practical move';

    const bestNote =
      cls !== 'best' && bestSan && bestSan !== san
        ? ` Engine slightly preferred ${prefix}${bestSan}.`
        : '';

    return `${prefix}${san} is ${meta.label} — ${qualifier}, ${details[0]} (${evalStr}).${bestNote}`;
  }

  // Inaccuracy, Mistake, Miss, Blunder
  const bestClause = bestSan
    ? ` Best was ${prefix}${bestSan}${evalStr ? ` (${evalStr})` : ''}${bestLine ? `, continuing ${bestLine}` : ''}.`
    : '';

  if (cls === 'miss') {
    return `${prefix}${san} misses a major tactical chance (-${loss.toFixed(1)}% win probability).${bestClause}`;
  }

  const tacticalNote = plyData.is_check
    ? ' Despite the check, it concedes control.'
    : plyData.is_capture
      ? ' The capture walks into counterplay.'
      : '';

  return `${prefix}${san} is ${cls === 'inaccuracy' ? 'an' : 'a'} ${meta.label.toLowerCase()} (-${loss.toFixed(1)}% win chance).${tacticalNote}${bestClause}`;
}
