// Grafiku i notave (SVG i pastër, pa varësi): një shtyllë për lëndë, vija e mesatares.
const W = 640;
const H = 280;
const PAD = { l: 36, r: 16, t: 20, b: 54 };
const MAX = 10;

export default function GradeChart({ courses, average }) {
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const slot = innerW / courses.length;
  const barW = Math.min(64, slot * 0.55);
  const y = (v) => PAD.t + innerH - (v / MAX) * innerH;
  const summary = courses.map((c) => `${c.name}: ${c.grade.value ?? 'pa notë'}`).join('; ');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Grafiku i notave. ${summary}${average != null ? `. Mesatarja ${average}` : ''}`}>
      {[0, 2, 4, 6, 8, 10].map((t) => (
        <g key={t}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="stroke-line" strokeWidth="1" />
          <text x={PAD.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" className="fill-muted">
            {t}
          </text>
        </g>
      ))}

      {courses.map((c, i) => {
        const cx = PAD.l + slot * i + slot / 2;
        const v = c.grade.value;
        return (
          <g key={c.code}>
            <title>{`${c.name}: ${v ?? 'pa notë'}`}</title>
            {v != null ? (
              <>
                <rect x={cx - barW / 2} y={y(v)} width={barW} height={y(0) - y(v)} rx="3" className="fill-primary" />
                <text x={cx} y={y(v) - 6} textAnchor="middle" fontSize="14" fontWeight="600" className="fill-ink">
                  {v}
                </text>
              </>
            ) : (
              <text x={cx} y={y(0) - 8} textAnchor="middle" fontSize="12" className="fill-muted">
                pa notë
              </text>
            )}
            <text x={cx} y={H - 30} textAnchor="middle" fontSize="12" fontWeight="600" className="fill-ink">
              {c.code}
            </text>
            <text x={cx} y={H - 14} textAnchor="middle" fontSize="10.5" className="fill-muted">
              {c.name.length > 22 ? `${c.name.slice(0, 21)}…` : c.name}
            </text>
          </g>
        );
      })}

      {average != null && (
        <g>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(average)} y2={y(average)} className="stroke-ok" strokeWidth="1.5" strokeDasharray="6 4" />
          <text x={W - PAD.r} y={y(average) - 5} textAnchor="end" fontSize="11" fontWeight="600" className="fill-ok">
            Mesatarja {average}
          </text>
        </g>
      )}
    </svg>
  );
}
