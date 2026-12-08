// The Results section: one Plotly chart that follows the step being read.
// Plotly and results.json load only when the section is about one viewport away.
import { prefersReducedMotion } from './state';

type Est = { est: number; lo: number; hi: number; verdict: 'closer' | 'farther' | 'inconclusive'; nWsi?: number };
type Measure = {
  label: string; axis: string; unit: string; level: string;
  perWsi: Record<string, number[]>; overall: Record<string, Est>; quartiles: Record<string, Record<string, Est>>;
};
type Results = {
  methods: string[]; methodLabels: Record<string, string>; methodColors: Record<string, string>;
  wsis: { id: string; cohort: number; roi: string | null }[]; measures: Record<string, Measure>;
};
type Level = 'colour' | 'stain' | 'pq' | 'representation' | 'synthesis';

const BASE = import.meta.env.BASE_URL;
const $ = (id: string) => document.getElementById(id)!;
const QUARTILES = ['Q1', 'Q2', 'Q3', 'Q4'];
const CHIPS: Record<Level, { id: string; label: string }[]> = {
  colour: [],
  stain: [
    { id: 'stain_H', label: 'H-like vector' },
    { id: 'stain_E', label: 'E-like vector' },
    { id: 'stain_sep', label: 'Separation' },
  ],
  pq: [],
  representation: [
    { id: 'representation', label: 'Mean of five' },
    { id: 'fm_uni_v2', label: 'UNI-v2' },
    { id: 'fm_virchow', label: 'Virchow' },
    { id: 'fm_conch_v15', label: 'CONCH-v1.5' },
    { id: 'fm_phikon_v2', label: 'Phikon-v2' },
    { id: 'fm_resnet50', label: 'ResNet50' },
  ],
  synthesis: [
    { id: 'colour', label: 'Colour' },
    { id: 'stain_H', label: 'H-like' },
    { id: 'stain_E', label: 'E-like' },
    { id: 'stain_sep', label: 'Separation' },
    { id: 'representation', label: 'Representation' },
  ],
};
const DEFAULT_MEASURE: Record<Level, string> = {
  colour: 'colour', stain: 'stain_H', pq: 'pq', representation: 'representation', synthesis: 'colour',
};

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function verdictWords(level: Level, v: Est['verdict']): string {
  if (v === 'inconclusive') return 'inconclusive';
  if (level === 'pq') return v === 'closer' ? 'conclusively higher agreement' : 'conclusively lower agreement';
  return v === 'closer' ? 'conclusively closer' : 'conclusively farther';
}

// Plotly and results.json load after the viewer's first view, when the browser is idle,
// or at once if the visitor reaches the Results first.
export function initResults(): void {
  const section = document.getElementById('results');
  if (!section) return;
  let started = false;
  const go = () => {
    if (started) return;
    started = true;
    io.disconnect();
    start().catch((err) => {
      console.error(err);
      $('plot').innerHTML = '<div class="skeleton">The chart could not be loaded.</div>';
    });
  };
  // "Reached" means the section is in the upper three quarters of the viewport, so that a few pixels
  // showing under the first screen do not load Plotly before the first view.
  const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && go(), {
    rootMargin: '0px 0px -25% 0px',
  });
  io.observe(section);
  const later = () =>
    'requestIdleCallback' in window ? (window as any).requestIdleCallback(go, { timeout: 3000 }) : setTimeout(go, 1000);
  if ((window as any).__fadebenchReady) later();
  else window.addEventListener('fadebench:viewer-ready', later, { once: true });
}

async function start(): Promise<void> {
  const [plotlyMod, res] = await Promise.all([
    import('plotly.js-basic-dist-min'),
    fetch(`${BASE}data/results.json`).then((r) => {
      if (!r.ok) throw new Error(`results.json: HTTP ${r.status}`);
      return r.json() as Promise<Results>;
    }),
  ]);
  const Plotly: any = (plotlyMod as any).default || plotlyMod;
  const plot = $('plot');
  plot.innerHTML = '';
  const narrow = matchMedia('(max-width: 980px)');
  const state = { level: 'colour' as Level, measure: { ...DEFAULT_MEASURE }, view: 'all' as 'all' | 'quartile', table: false };
  const transition = () => (prefersReducedMotion() ? { duration: 0 } : { duration: 500, easing: 'cubic-in-out' });

  const font = { family: getComputedStyle(document.body).fontFamily, size: 12.5, color: '#16161a' };
  const compact = () => plot.clientWidth < 520;
  const ticks = () =>
    compact()
      ? { ticktext: res.methods.map((m) => res.methodLabels[m]), tickfont: { size: 10 }, tickangle: 0 }
      : { ticktext: res.methods.map((m) => `<span style="color:${res.methodColors[m]}">●</span> ${res.methodLabels[m]}`), tickfont: { size: 12.5 }, tickangle: 0 };

  function jitter(i: number): number {
    return (((i * 0.6180339887) % 1) - 0.5) * 0.34;
  }

  function dotFigure(name: string): { data: any[]; layout: any } {
    const meas = res.measures[name];
    const level = state.level;
    const data: any[] = [];
    let lo = 0;
    let hi = 0;
    res.methods.forEach((m, k) => {
      const color = res.methodColors[m];
      const vals = meas.perWsi[m];
      const showPoints = state.view === 'all';
      data.push({
        type: 'scatter', mode: 'markers', name: `${m}-wsi`, hoverlabel: { bgcolor: '#fff' },
        x: showPoints ? vals.map((_, i) => k + jitter(i)) : [],
        y: showPoints ? vals : [],
        customdata: showPoints ? vals.map((_, i) => [res.wsis[i].id, res.wsis[i].cohort, res.wsis[i].roi ? 'Click to open its ROI in the viewer' : '']) : [],
        marker: { size: 6.5, color: rgba(color, 0.42), line: { width: 0 } },
        hovertemplate: '<b>%{customdata[0]}</b> · cohort %{customdata[1]}<br>%{y:.3f}<br><i>%{customdata[2]}</i><extra></extra>',
      });
      if (showPoints) {
        lo = Math.min(lo, ...vals);
        hi = Math.max(hi, ...vals);
      }
    });
    res.methods.forEach((m, k) => {
      const color = res.methodColors[m];
      const ests: (Est & { q?: string })[] =
        state.view === 'all' ? [meas.overall[m]] : QUARTILES.map((q) => ({ ...meas.quartiles[q][m], q }));
      const xs = state.view === 'all' ? [k] : [-0.27, -0.09, 0.09, 0.27].map((d) => k + d);
      ests.forEach((e) => {
        lo = Math.min(lo, e.lo);
        hi = Math.max(hi, e.hi);
      });
      data.push({
        type: 'scatter', mode: 'markers', name: `${m}-est`, hoverlabel: { bgcolor: '#fff' },
        x: xs,
        y: ests.map((e) => e.est),
        error_y: {
          type: 'data', symmetric: false, color, thickness: 2, width: 0,
          array: ests.map((e) => e.hi - e.est), arrayminus: ests.map((e) => e.est - e.lo),
        },
        marker: {
          size: state.view === 'all' ? 14 : 11, color: ests.map((e) => (e.verdict === 'inconclusive' ? '#ffffff' : color)),
          symbol: 'diamond', line: { color, width: 2 },
        },
        customdata: ests.map((e) => [
          res.methodLabels[m], e.lo.toFixed(3), e.hi.toFixed(3), verdictWords(level, e.verdict),
          e.q ? `${e.q} · ${e.nWsi} WSIs<br>` : 'All 32 WSIs<br>',
        ]),
        hovertemplate: '<b>%{customdata[0]}</b><br>%{customdata[4]}Estimate %{y:.3f}<br>95% CI %{customdata[1]} to %{customdata[2]}<br>%{customdata[3]}<extra></extra>',
      });
    });
    const pad = (hi - lo) * 0.08 || 0.1;
    const y0 = lo - pad;
    const y1 = hi + pad;
    const up = level === 'pq' ? 'higher agreement' : 'closer to reference';
    const down = level === 'pq' ? 'lower agreement' : 'farther from reference';
    return {
      data,
      layout: {
        font, margin: { l: 64, r: 12, t: 12, b: 44 }, paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
        showlegend: false, hovermode: 'closest', dragmode: false, transition: transition(),
        xaxis: { range: [-0.6, res.methods.length - 0.4], tickvals: res.methods.map((_, k) => k), ...ticks(), fixedrange: true, showgrid: false, zeroline: false },
        yaxis: { range: [y0, y1], title: { text: meas.axis, font: { size: compact() ? 11 : 12.5 } }, fixedrange: true, gridcolor: '#efeff1', zeroline: false },
        shapes: [
          { type: 'rect', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: 0, y1, fillcolor: '#eaf4ec', line: { width: 0 }, layer: 'below' },
          { type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: 0, y1: 0, line: { color: '#6b6e75', width: 1.2, dash: 'dash' } },
        ],
        annotations: [
          { xref: 'paper', x: 0.005, yref: 'y', y: y1, yanchor: 'top', xanchor: 'left', text: up, showarrow: false, font: { size: 11.5, color: '#3d7a4a' } },
          { xref: 'paper', x: 0.005, yref: 'y', y: y0, yanchor: 'bottom', xanchor: 'left', text: down, showarrow: false, font: { size: 11.5, color: '#8a5a5a' } },
        ],
      },
    };
  }

  function synthesisFigure(xName: string): { data: any[]; layout: any } {
    const xm = res.measures[xName];
    const ym = res.measures.pq;
    const data = res.methods.map((m) => {
      const x = xm.overall[m];
      const y = ym.overall[m];
      const color = res.methodColors[m];
      return {
        type: 'scatter', mode: 'markers+text', name: m, hoverlabel: { bgcolor: '#fff' },
        x: [x.est], y: [y.est], text: [res.methodLabels[m]], textposition: 'top right', textfont: { size: 12, color },
        error_x: { type: 'data', symmetric: false, array: [x.hi - x.est], arrayminus: [x.est - x.lo], color, thickness: 1.8, width: 0 },
        error_y: { type: 'data', symmetric: false, array: [y.hi - y.est], arrayminus: [y.est - y.lo], color, thickness: 1.8, width: 0 },
        marker: { size: 14, symbol: 'diamond', color, line: { color, width: 2 } },
        customdata: [[res.methodLabels[m], x.lo.toFixed(3), x.hi.toFixed(3), y.lo.toFixed(3), y.hi.toFixed(3), verdictWords('colour', x.verdict), verdictWords('pq', y.verdict)]],
        hovertemplate: `<b>%{customdata[0]}</b><br>${xm.label}: %{x:.3f} (%{customdata[1]} to %{customdata[2]}), %{customdata[5]}<br>PQ: %{y:.3f} (%{customdata[3]} to %{customdata[4]}), %{customdata[6]}<extra></extra>`,
      };
    });
    const xs = res.methods.flatMap((m) => [xm.overall[m].lo, xm.overall[m].hi, 0]);
    const ys = res.methods.flatMap((m) => [ym.overall[m].lo, ym.overall[m].hi, 0]);
    const px = (Math.max(...xs) - Math.min(...xs)) * 0.12;
    const py = (Math.max(...ys) - Math.min(...ys)) * 0.14;
    const x0 = Math.min(...xs) - px;
    const x1 = Math.max(...xs) + px * 2.2;
    const y0 = Math.min(...ys) - py;
    const y1 = Math.max(...ys) + py;
    return {
      data,
      layout: {
        font, margin: { l: 64, r: 12, t: 12, b: 48 }, paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
        showlegend: false, hovermode: 'closest', dragmode: false, transition: transition(),
        xaxis: { range: [x0, x1], title: { text: xm.axis, font: { size: 12.5 } }, fixedrange: true, gridcolor: '#efeff1', zeroline: false },
        yaxis: { range: [y0, y1], title: { text: 'PQ recovery', font: { size: 12.5 } }, fixedrange: true, gridcolor: '#efeff1', zeroline: false },
        shapes: [
          { type: 'rect', xref: 'x', x0: 0, x1, yref: 'y', y0, y1, fillcolor: 'rgba(234,244,236,0.9)', line: { width: 0 }, layer: 'below' },
          { type: 'rect', xref: 'x', x0, x1, yref: 'y', y0: 0, y1, fillcolor: 'rgba(232,236,248,0.6)', line: { width: 0 }, layer: 'below' },
          { type: 'line', xref: 'x', x0: 0, x1: 0, yref: 'y', y0, y1, line: { color: '#6b6e75', width: 1.2, dash: 'dash' } },
          { type: 'line', xref: 'x', x0, x1, yref: 'y', y0: 0, y1: 0, line: { color: '#6b6e75', width: 1.2, dash: 'dash' } },
        ],
        annotations: [
          { xref: 'x', x: x1, yref: 'y', y: y0, xanchor: 'right', yanchor: 'bottom', text: 'image closer', showarrow: false, font: { size: 11.5, color: '#3d7a4a' } },
          { xref: 'x', x: x0, yref: 'y', y: y1, xanchor: 'left', yanchor: 'top', text: 'higher agreement', showarrow: false, font: { size: 11.5, color: '#3b4f8f' } },
        ],
      },
    };
  }

  function legend(): void {
    const el = $('legend');
    if (state.level === 'synthesis') {
      el.innerHTML = 'Diamonds: overall estimates; lines: 95% confidence intervals. Green: closer to the reference on the image measure; blue: higher nucleus agreement.';
    } else if (state.view === 'all') {
      el.innerHTML = 'Points: the 32 test WSIs. Diamonds: overall estimate with its 95% CI (filled: conclusive; hollow: inconclusive).';
    } else {
      el.innerHTML = 'Within each method, Q1 to Q4 from left to right (Q1, smallest colour difference between the faded Original and its reference; Q4, largest). Filled: conclusive; hollow: inconclusive.';
    }
  }

  function table(): void {
    const wrap = $('table-wrap');
    if (!state.table) {
      wrap.hidden = true;
      return;
    }
    const rows: string[] = [];
    const lab = (m: string) => res.methodLabels[m];
    const ci = (e: Est) => `${e.lo.toFixed(3)} to ${e.hi.toFixed(3)}`;
    if (state.level === 'synthesis') {
      const xm = res.measures[state.measure.synthesis];
      rows.push(`<tr><th>Method</th><th>${xm.label}</th><th>95% CI</th><th>PQ recovery</th><th>95% CI</th></tr>`);
      for (const m of res.methods) {
        const x = xm.overall[m];
        const y = res.measures.pq.overall[m];
        rows.push(`<tr><td>${lab(m)}</td><td>${x.est.toFixed(3)}</td><td>${ci(x)}</td><td>${y.est.toFixed(3)}</td><td>${ci(y)}</td></tr>`);
      }
    } else {
      const meas = res.measures[state.measure[state.level]];
      if (state.view === 'all') {
        rows.push(`<tr><th>Method</th><th>Estimate</th><th>95% CI</th><th>Verdict</th></tr>`);
        for (const m of res.methods) {
          const e = meas.overall[m];
          rows.push(`<tr><td>${lab(m)}</td><td>${e.est.toFixed(3)}</td><td>${ci(e)}</td><td>${verdictWords(state.level, e.verdict)}</td></tr>`);
        }
      } else {
        rows.push(`<tr><th>Method</th>${QUARTILES.map((q) => `<th>${q}</th>`).join('')}</tr>`);
        for (const m of res.methods) {
          rows.push(`<tr><td>${lab(m)}</td>${QUARTILES.map((q) => {
            const e = meas.quartiles[q][m];
            return `<td title="95% CI ${ci(e)}">${e.est.toFixed(3)}${e.verdict === 'inconclusive' ? '' : '*'}</td>`;
          }).join('')}</tr>`);
        }
        rows.push(`<tr><td colspan="5" class="muted">* conclusive (95% CI excludes zero); hover a cell for its CI.</td></tr>`);
      }
    }
    wrap.innerHTML = `<table>${rows.join('')}</table>`;
    wrap.hidden = false;
  }

  function chips(): void {
    const box = $('measure-chips');
    const list = CHIPS[state.level];
    box.innerHTML = list
      .map((c) => `<button class="pill" data-measure="${c.id}" aria-pressed="${state.measure[state.level] === c.id}">${c.label}</button>`)
      .join('');
    box.querySelectorAll<HTMLElement>('[data-measure]').forEach((b) =>
      b.addEventListener('click', () => {
        state.measure[state.level] = b.dataset.measure!;
        render();
      }),
    );
    const seg = $('view-seg');
    seg.style.visibility = state.level === 'synthesis' ? 'hidden' : 'visible';
    seg.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
    document.querySelectorAll<HTMLElement>('[data-level]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.level === state.level)));
    document.querySelectorAll<HTMLElement>('.step').forEach((s) => s.classList.toggle('active', s.dataset.step === state.level));
  }

  let first = true;
  function render(): void {
    chips();
    const fig = state.level === 'synthesis' ? synthesisFigure(state.measure.synthesis) : dotFigure(state.measure[state.level]);
    const config = {
      displaylogo: false, responsive: true, displayModeBar: 'hover', modeBarButtons: [['toImage']],
      toImageButtonOptions: { filename: `fadebench-${state.level === 'synthesis' ? 'all-measures-' + state.measure.synthesis : state.measure[state.level]}`, scale: 2 },
    };
    if (first) {
      Plotly.newPlot(plot, fig.data, { ...fig.layout, transition: { duration: 0 } }, config);
      first = false;
      (plot as any).on('plotly_click', (ev: any) => {
        const p = ev?.points?.[0];
        if (!p || !String(p.data?.name || '').endsWith('-wsi')) return;
        const wsi = res.wsis[p.pointIndex];
        if (wsi?.roi) window.dispatchEvent(new CustomEvent('fadebench:roi', { detail: wsi.roi }));
      });
    } else {
      Plotly.react(plot, fig.data, fig.layout, config);
    }
    legend();
    table();
  }

  function setLevel(level: Level, fromScroll: boolean): void {
    if (state.level === level) return;
    state.level = level;
    render();
    if (!fromScroll) {
      const step = document.getElementById(`step-${level}`);
      if (step && !narrow.matches) window.dispatchEvent(new CustomEvent('fadebench:scroll-to', { detail: step }));
    }
  }

  document.querySelectorAll<HTMLElement>('[data-level]').forEach((b) =>
    b.addEventListener('click', () => setLevel(b.dataset.level as Level, false)),
  );
  $('view-seg').querySelectorAll<HTMLElement>('[data-view]').forEach((b) =>
    b.addEventListener('click', () => {
      state.view = b.dataset.view as 'all' | 'quartile';
      render();
    }),
  );
  $('toggle-table').addEventListener('click', (e) => {
    state.table = !state.table;
    (e.currentTarget as HTMLElement).setAttribute('aria-expanded', String(state.table));
    (e.currentTarget as HTMLElement).textContent = state.table ? 'Hide table' : 'Show as table';
    table();
  });

  // Scrollytelling: the step crossing the middle of the screen sets the level (desktop only).
  const stepIo = new IntersectionObserver(
    (entries) => {
      if (narrow.matches) return;
      for (const e of entries) if (e.isIntersecting) setLevel((e.target as HTMLElement).dataset.step as Level, true);
    },
    { rootMargin: '-45% 0px -50% 0px' },
  );
  document.querySelectorAll('.step').forEach((s) => stepIo.observe(s));

  render();
}
