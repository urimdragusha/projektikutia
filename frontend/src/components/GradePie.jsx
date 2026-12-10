// Transkripta në formë grafike: shpërndarja e notave 6–10 si grafik rrethor (SVG i pastër, pa varësi).
const GRADES = [
  { value: 6, color: '#36D1E8' },
  { value: 7, color: '#7466C0' },
  { value: 8, color: '#FFBE46' },
  { value: 9, color: '#F04E4E' },
  { value: 10, color: '#7AC96F' },
];
const SIZE = 340;
const R = 160;
const C = SIZE / 2;

function point(angle) {
  // 0 = lart, në drejtim të akrepave të orës
  return [C + R * Math.sin(angle), C - R * Math.cos(angle)];
}

function slicePath(start, end) {
  const [x1, y1] = point(start);
  const [x2, y2] = point(end);
  const large = end - start > Math.PI ? 1 : 0;
  return `M ${C} ${C} L ${x1} ${y1} A ${R} ${R} 0 ${large} 1 ${x2} ${y2} Z`;
}

export default function GradePie({ courses }) {
  const values = courses.map((c) => c.grade.value).filter((v) => v != null && v >= 6);
  const total = values.length;
  const slices = GRADES.map((g) => ({ ...g, count: values.filter((v) => v === g.value).length })).filter((g) => g.count > 0);

  let angle = 0;
  const arcs = slices.map((s) => {
    const sweep = (s.count / total) * Math.PI * 2;
    const arc = { ...s, start: angle, end: angle + sweep, pct: Math.round((s.count / total) * 100) };
    angle += sweep;
    return arc;
  });
  const summary = arcs.map((a) => `Nota ${a.value}: ${a.count} (${a.pct}%)`).join('; ');

  return (
    <section className="card overflow-hidden">
      <h2 className="border-b border-line px-5 py-4 font-sans text-lg font-semibold text-muted">Transkripta në formë grafike</h2>
      <div className="px-5 py-6">
        {total === 0 ? (
          <p className="py-10 text-center text-sm text-muted">Ende nuk ka nota për t'u shfaqur.</p>
        ) : (
          <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="mx-auto h-auto w-full max-w-xs" role="img" aria-label={`Shpërndarja e notave. ${summary}`}>
            {arcs.length === 1 ? (
              <circle cx={C} cy={C} r={R} fill={arcs[0].color}>
                <title>{`Nota ${arcs[0].value}: ${arcs[0].count} lëndë (100%)`}</title>
              </circle>
            ) : (
              arcs.map((a) => (
                <path key={a.value} d={slicePath(a.start, a.end)} fill={a.color} stroke="#fff" strokeWidth="1.5">
                  <title>{`Nota ${a.value}: ${a.count} lëndë (${a.pct}%)`}</title>
                </path>
              ))
            )}
          </svg>
        )}
        <ul className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm">
          {GRADES.map((g) => {
            const n = values.filter((v) => v === g.value).length;
            return (
              <li key={g.value} className="flex items-center gap-1.5" title={`${n} lëndë`}>
                <span className="inline-block h-3 w-3" style={{ background: g.color }} aria-hidden />
                Nota {g.value}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
