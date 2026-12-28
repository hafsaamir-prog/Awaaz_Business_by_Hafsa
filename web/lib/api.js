'use client';
import { io } from 'socket.io-client';

function resolveBase() {
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (typeof window !== 'undefined') {
    const { hostname, protocol } = window.location;
    // In GitHub Codespaces, rewrite port 3001 -> 4000 when env URL is unset or still localhost.
    const cs = hostname.match(/^(.+)-\d+\.(app\.github\.dev|githubpreview\.dev)$/);
    if (cs && (!envUrl || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(envUrl))) {
      return `${protocol}//${cs[1]}-4000.${cs[2]}`;
    }
  }
  return envUrl || 'http://localhost:4000';
}

export const BASE = resolveBase();
const KEY = 'awaaz.session';

export const getSession = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const setSession = (s) => localStorage.setItem(KEY, JSON.stringify(s));
export const clearSession = () => localStorage.removeItem(KEY);

async function refresh() {
  const s = getSession();
  if (!s?.refreshToken) return null;
  const r = await fetch(`${resolveBase()}/api/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: s.refreshToken }) });
  if (!r.ok) { clearSession(); return null; }
  const t = await r.json();
  setSession({ ...s, ...t });
  return t.accessToken;
}

export async function api(path, { method = 'GET', body, form } = {}, retry = true) {
  const s = getSession();
  const headers = {};
  if (s?.accessToken) headers.Authorization = `Bearer ${s.accessToken}`;
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch(`${resolveBase()}${path}`, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  if (r.status === 401 && retry && s?.refreshToken && !path.startsWith('/api/auth')) {
    if (await refresh()) return api(path, { method, body, form }, false);
    if (typeof window !== 'undefined') window.location.href = '/';
  }
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(data?.error?.message || 'error'), { status: r.status, code: data?.error?.code, details: data?.error?.details });
  return data;
}

let socket;
export function connectSocket() {
  const s = getSession();
  if (!s?.accessToken) return null;
  if (socket?.connected) return socket;
  socket?.close();
  socket = io(resolveBase(), { auth: { token: s.accessToken }, transports: ['websocket', 'polling'] });
  return socket;
}
export const closeSocket = () => { socket?.close(); socket = undefined; };
