import { useSyncExternalStore } from 'react';

/** Light or dark, and the main colour. This browser remembers the choice; the server keeps the last one for a new browser. */
const system = matchMedia('(prefers-color-scheme: light)');
const watchers = new Set();

/** index.html does the same before the first paint, so that the page does not flash. */
function paint() {
  const { theme, accent } = chosen();
  document.documentElement.dataset.theme = theme === 'auto' ? (system.matches ? 'light' : 'dark') : theme;
  document.documentElement.dataset.accent = accent;
  watchers.forEach((f) => f());
}
const chosen = () => ({ theme: localStorage.theme || 'dark', accent: localStorage.accent || 'blue' });
export function choose(next) { Object.assign(localStorage, next); paint(); }
/** A browser without a choice of its own takes the one saved on the server. */
export function adopt(saved) { if (saved?.theme && !localStorage.theme) choose({ theme: saved.theme, accent: saved.accent || 'blue' }); }

/** The choice, and `shown`: the theme on the screen now. Follows changes of the device and of other tabs. */
export function useTheme() {
  const now = useSyncExternalStore((f) => { watchers.add(f); return () => watchers.delete(f); }, () => { const c = chosen(); return `${c.theme} ${c.accent} ${document.documentElement.dataset.theme}`; });
  const [theme, accent, shown] = now.split(' ');
  return { theme, accent, shown };
}

system.addEventListener('change', paint);
addEventListener('storage', paint);
