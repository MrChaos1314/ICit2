import { cadMatchLabel } from '../lib/kicad-matching';
export default function CadMatchBadge({ match, compact = false }) {
  const label = cadMatchLabel(match);
  return (
    <span
      className={`cad-match cad-match-${match.quality}`}
      title={`${label}: ${match.basis}`}
      aria-label={`${label}: ${match.basis}`}
    >
      {compact
        ? match.quality === 'exact'
          ? '1:1'
          : match.quality === 'nearest'
            ? '≈'
            : '?'
        : label}
    </span>
  );
}
