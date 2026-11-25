// View state of the comparison viewer, mirrored in the URL hash (#roi=…&l=…&r=…&n=0|1).

export type Right = 'desres' | 'original';
export type ViewState = { roi: string; left: string; right: Right; nuclei: boolean };

export const DEFAULT_STATE: ViewState = { roi: 'sample-a', left: 'original', right: 'desres', nuclei: false };

const LEFT = ['original', 'reinhard', 'macenko', 'vahadane', 'pix2pix', 'stainnet'];

export function readHash(validRois: string[]): ViewState {
  const p = new URLSearchParams(location.hash.slice(1));
  const s = { ...DEFAULT_STATE };
  const roi = p.get('roi');
  if (roi && validRois.includes(roi)) s.roi = roi;
  const l = p.get('l');
  if (l && LEFT.includes(l)) s.left = l;
  const r = p.get('r');
  if (r === 'desres' || r === 'original') s.right = r;
  s.nuclei = p.get('n') === '1';
  return s;
}

export function writeHash(s: ViewState): void {
  const p = new URLSearchParams({ roi: s.roi, l: s.left, r: s.right, n: s.nuclei ? '1' : '0' });
  history.replaceState(null, '', `#${p.toString()}`);
}

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
