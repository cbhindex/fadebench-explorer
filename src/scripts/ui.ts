// Small interface pieces: the BibTeX copy button and the figure lightbox.

const BASE = import.meta.env.BASE_URL;

export function initUi(): void {
  const copy = document.getElementById('copy-bib');
  copy?.addEventListener('click', async () => {
    const text = document.getElementById('bibtex')?.textContent || '';
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Select and copy the text above';
    }
    setTimeout(() => (copy.textContent = 'Copy BibTeX'), 1800);
  });

  document.querySelectorAll<HTMLElement>('[data-open-roi]').forEach((b) =>
    b.addEventListener('click', () =>
      window.dispatchEvent(new CustomEvent('fadebench:roi', { detail: b.dataset.openRoi })),
    ),
  );

  const dialog = document.getElementById('lightbox') as HTMLDialogElement | null;
  const img = document.getElementById('lightbox-img') as HTMLImageElement | null;
  const title = document.getElementById('lightbox-title');
  const figures: { id: string; name: string; title: string }[] = JSON.parse(
    document.getElementById('figures-data')?.textContent || '[]',
  );
  if (!dialog || !img || !title) return;
  document.querySelectorAll<HTMLElement>('[data-figure]').forEach((b) =>
    b.addEventListener('click', () => {
      const f = figures.find((x) => x.id === b.dataset.figure);
      if (!f) return;
      img.src = `${BASE}fig/${f.id}.webp`;
      img.alt = `${f.name}: ${f.title}`;
      title.textContent = `${f.name}. ${f.title}`;
      dialog.showModal();
    }),
  );
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
}
