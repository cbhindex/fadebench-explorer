// Reveal on scroll, light smooth scrolling (Lenis) and in-page scrolling helpers.
import Lenis from 'lenis';
import { prefersReducedMotion } from './state';

export function initMotion(): void {
  const reduced = prefersReducedMotion();
  const navOffset = -64;

  // Reveal elements once as they enter the viewport.
  const items = document.querySelectorAll<HTMLElement>('[data-reveal]');
  if (reduced || !('IntersectionObserver' in window)) {
    items.forEach((el) => el.classList.add('in'));
  } else {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('in');
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );
    items.forEach((el) => io.observe(el));
  }

  // Lenis: smooth wheel scrolling of the page; off over elements marked data-lenis-prevent.
  let lenis: Lenis | null = null;
  if (!reduced) {
    lenis = new Lenis({ lerp: 0.1, wheelMultiplier: 1, smoothWheel: true });
    const raf = (t: number) => {
      lenis!.raf(t);
      requestAnimationFrame(raf);
    };
    requestAnimationFrame(raf);
  }

  const scrollTo = (target: HTMLElement | number) => {
    if (lenis) lenis.scrollTo(target as any, { offset: typeof target === 'number' ? 0 : navOffset, duration: 1.0 });
    else if (typeof target === 'number') window.scrollTo({ top: target, behavior: reduced ? 'auto' : 'smooth' });
    else window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY + navOffset, behavior: reduced ? 'auto' : 'smooth' });
  };

  document.querySelectorAll<HTMLAnchorElement>('a[data-scroll], a.brand').forEach((a) =>
    a.addEventListener('click', (e) => {
      const id = a.getAttribute('href')?.slice(1);
      const el = id ? document.getElementById(id) : null;
      if (!el) return;
      e.preventDefault();
      scrollTo(id === 'top' ? 0 : el);
    }),
  );
  window.addEventListener('fadebench:scroll-top', () => scrollTo(0));
  window.addEventListener('fadebench:scroll-to', (e) => scrollTo((e as CustomEvent).detail as HTMLElement));

  // A hairline under the navigation bar once the page has scrolled.
  const onScroll = () => document.documentElement.classList.toggle('scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}
