import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from './ui.jsx';

export async function api(path, { method = 'GET', body, form } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
  } catch {
    throw new Error('The studio server is not responding');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error ?? 'The studio server is not responding'), { status: res.status });
  return data;
}

export const useGet = (path, options = {}) => useQuery({ queryKey: [path], queryFn: () => api(path), enabled: !!path, ...options });

/** Run a change, refresh what is on screen and show errors as a toast. Resolves to undefined on failure. */
export function useAct() {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const act = async (path, options, done) => {
    setBusy(true);
    try {
      const out = await api(path, { method: 'POST', ...options });
      await client.invalidateQueries();
      if (done) toast(done);
      return out;
    } catch (e) {
      toast(e.message, true);
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return [act, busy];
}

/** Address of a real picture, or undefined when there is none yet (then show a placeholder). */
export const src = (art) => (/^(\/(?!\/)|https:\/\/i\d?\.ytimg\.com\/|data:image\/)/.test(art ?? '') ? art : undefined);
export const mmss = (s = 0) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const two = (n = 0) => String(n).padStart(2, '0');
export const num = (n) => (n ?? 0).toLocaleString('en-US');
export const short = (n = 0) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}K` : String(n));
export const fmt = (f) => (f === 'short' ? 'Short' : 'Long-form');
export const left = (s) => (s >= 90 ? `${Math.round(s / 60)} min` : `${s} sec`);
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function when(value, time = false) {
  if (!value) return '';
  const d = new Date(value);
  const mid = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((mid(new Date()) - mid(d)) / 864e5);
  const t = `${two(d.getHours())}:${two(d.getMinutes())}`;
  if (days === 0) return `Today, ${t}`;
  const day = days === 1 ? 'Yesterday' : days > 1 && days < 7 ? d.toLocaleDateString('en-GB', { weekday: 'short' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return time ? `${day}, ${t}` : day;
}

/** Where a video card should lead, based on what it needs next. */
export const videoLink = (v) => ({ writing: `/videos/${v._id}/writing`, working: `/videos/${v._id}/producing`, ready: `/videos/${v._id}/preview`, published: `/videos/${v._id}/preview` })[v.status] ?? `/videos/${v._id}/script`;

let playing;
/** Say one line with a studio voice. Resolves when it starts playing; a new call stops the last one. */
export async function say(text, voice, own = {}) {
  playing?.pause();
  const { url } = await api('/speech', { method: 'POST', body: { text, voice, ...own } });
  playing?.pause();
  playing = new Audio(url);
  await playing.play();
}
