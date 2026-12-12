import { settings } from '../store/records.js';
export function applySettings(s = settings()) {
  document.documentElement.style.setProperty('--fs-scale', s.fontScale);
  document.documentElement.dataset.lh = s.lineHeight || 'normal';
  const dark = s.theme === 'dark' || (s.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
