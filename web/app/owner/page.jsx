'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, clearSession, closeSocket, connectSocket, getSession, setSession } from '../../lib/api';
import { LANGS, meta, speak, t } from '../../lib/i18n';
import { useRecorder } from '../../lib/useRecorder';
import CommandCard from '../../components/CommandCard';

const money = (n) => `Rs. ${Number(n || 0).toLocaleString('en-PK')}`;
const BADGE = { done: '✅', failed: '❌', cancelled: '✖️', expired: '⌛', unsupported: '🙏', needs_input: '❓', ready: '👆', executing: '⏳', understanding: '⏳', listening: '👂' };

export default function Owner() {
  const router = useRouter();
  const qc = useQueryClient();
  const [session, setSessionState] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [live, setLive] = useState({});
  const [banner, setBanner] = useState('');
  const [langOpen, setLangOpen] = useState(false);
  const [langBusy, setLangBusy] = useState(false);
  const { recording, seconds, error: micError, start, stop } = useRecorder();

  useEffect(() => {
    const s = getSession();
    if (!s || s.user.role !== 'owner') return router.replace('/');
    if (!s.user.onboarded) return router.replace('/onboarding');
    setSessionState(s);
    // Sync latest saved language & business name from the server in case localStorage is stale.
    api('/api/owner/me').then((me) => {
      if (me?.language && me.language !== s.user.language) {
        const synced = { ...s, user: { ...s.user, language: me.language, businessName: me.businessName || s.user.businessName } };
        setSession(synced);
        setSessionState(synced);
      }
    }).catch(() => {});
  }, [router]);
  const lang = session?.user.language || 'ur';
  const L = (k) => t(lang, k);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
      document.documentElement.dir = meta(lang).dir;
    }
  }, [lang]);

  const health = useQuery({ queryKey: ['health'], queryFn: () => api('/health'), enabled: !!session, staleTime: 30_000 });
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api('/api/owner/dashboard'), enabled: !!session });
  const hist = useQuery({
    queryKey: ['commands'],
    queryFn: () => api('/api/owner/commands?limit=10'),
    enabled: !!session,
    // Polling fallback so UI never stays stuck on "listening"/"understanding" if Socket.IO drops on Codespaces.
    refetchInterval: (query) => {
      const rows = query.state.data || [];
      const hasPending = rows.some((c) => ['listening', 'understanding', 'executing'].includes(c.status));
      const activePending = activeId && ['listening', 'understanding', 'executing'].includes(live[activeId]?.status);
      return hasPending || activePending ? 1500 : false;
    },
  });

  // live updates: tenant-scoped Socket.IO room (joined by the server from the verified token)
  useEffect(() => {
    if (!session) return;
    const s = connectSocket();
    if (!s) return;
    const onStatus = ({ id, command }) => { if (command) setLive((m) => ({ ...m, [id]: command })); qc.invalidateQueries({ queryKey: ['commands'] }); };
    const onStale = () => qc.invalidateQueries({ queryKey: ['dashboard'] });
    s.on('command:status', onStatus); s.on('dashboard:stale', onStale);
    return () => { s.off('command:status', onStatus); s.off('dashboard:stale', onStale); };
  }, [session, qc]);

  const cmd = useMemo(() => (activeId ? live[activeId] || hist.data?.find((c) => c.id === activeId) : null), [activeId, live, hist.data]);

  // speak the important states aloud (best effort) so the owner does not need to read
  useEffect(() => {
    if (!cmd) return;
    if (cmd.status === 'ready') speak(lang, L('confirm') + '؟');
    if (cmd.status === 'needs_input') speak(lang, cmd.clarification?.kind === 'repeat' ? L('repeat') : L('sayMissing'));
    if (cmd.status === 'unsupported') speak(lang, L('unsupported'));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cmd?.status]);

  function audioExt(blob) {
    const type = String(blob?.type || '').toLowerCase();
    if (type.includes('ogg')) return 'ogg';
    if (type.includes('mp4') || type.includes('m4a')) return 'm4a';
    if (type.includes('wav')) return 'wav';
    return 'webm';
  }

  async function speakCommand(parentId) {
    if (recording) return stop();
    setBanner('');
    const blob = await start();
    if (!blob) return;
    const form = new FormData();
    form.set('audio', blob, `command.${audioExt(blob)}`);
    form.set('language', lang);
    if (parentId) form.set('parentId', parentId);
    // test/demo hook only: the API ignores this unless AI_MODE=mock
    if (process.env.NEXT_PUBLIC_ENABLE_MOCK) { const m = localStorage.getItem('awaaz.mockTranscript'); if (m) form.set('mockTranscript', m); }
    try {
      const r = await api('/api/owner/commands/voice', { method: 'POST', form });
      setActiveId(r.id);
      setLive((m) => ({ ...m, [r.id]: { id: r.id, status: 'listening' } }));
    } catch (e) { setBanner(e.code === 'VOICE_UNAVAILABLE' ? L('serverDown') : L('failed')); }
  }

  const MOCK = !!process.env.NEXT_PUBLIC_ENABLE_MOCK;
  const [typed, setTyped] = useState('');
  // Mock mode (no speech model): type the command in English instead of speaking it.
  async function sendTyped() {
    if (!typed.trim()) return;
    setBanner('');
    try {
      const r = await api('/api/owner/commands/text', { method: 'POST', body: { text: typed.trim(), language: lang } });
      setActiveId(r.id);
      setLive((m) => ({ ...m, [r.id]: { id: r.id, status: 'listening' } }));
      setTyped('');
    } catch (e) { setBanner(L('failed')); }
  }

  const act = (path, body) => api(`/api/owner/commands/${activeId}/${path}`, { method: 'POST', body }).then((c) => { setLive((m) => ({ ...m, [c.id]: c })); qc.invalidateQueries({ queryKey: ['commands'] }); });
  async function switchLanguage(nextLang) {
    if (nextLang === lang) { setLangOpen(false); return; }
    setBanner(''); setLangBusy(true);
    try {
      const r = await api('/api/owner/language', { method: 'PATCH', body: { language: nextLang } });
      const updated = { ...session, user: { ...session.user, language: r.language } };
      setSession(updated);
      setSessionState(updated);
      setLangOpen(false);
      speak(r.language, meta(r.language).native);
    } catch (e) {
      setBanner(`${L('failed')} (${e.status || 'network'}: ${e.message || 'API error'})`);
    }
    finally { setLangBusy(false); }
  }
  const logout = () => { closeSocket(); clearSession(); router.replace('/'); };

  if (!session) return null;
  return (
    <main className="mx-auto max-w-md p-4 pb-16 flex flex-col gap-5" dir={meta(lang).dir}>
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold truncate">🏪 {session.user.businessName}</h1>
        <div className="flex items-center gap-2 shrink-0">
          <button
            data-testid="lang-switch"
            translate="no"
            onClick={() => setLangOpen((v) => !v)}
            aria-label={L('changeLanguage')}
            aria-expanded={langOpen}
            className="h-12 px-3 rounded-full bg-white border-2 border-emerald-700 text-lg font-bold shadow whitespace-nowrap"
          >
            🌐 {meta(lang).native}
          </button>
          <button onClick={logout} aria-label={L('logout')} className="h-12 w-12 rounded-full bg-slate-200 text-2xl">⎋</button>
        </div>
      </header>

      {langOpen && (
        <section data-testid="lang-menu" aria-label={L('changeLanguage')} className="rounded-2xl bg-white p-3 shadow-lg border-2 border-emerald-700 flex flex-col gap-2">
          <div className="text-lg font-bold text-center">🌐 {L('changeLanguage')}</div>
          <div className="grid grid-cols-2 gap-2">
            {LANGS.map((l) => (
              <button
                key={l.code}
                translate="no"
                data-testid={`switch-lang-${l.code}`}
                disabled={langBusy}
                onClick={() => switchLanguage(l.code)}
                className={`h-14 rounded-xl text-2xl border-2 transition ${l.code === lang ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white border-slate-300 active:bg-emerald-100'} disabled:opacity-50`}
              >
                {l.native}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="grid grid-cols-2 gap-3" data-testid="summary">
        <div className="rounded-2xl bg-white p-4 shadow"><div className="text-lg">📈 {L('todaySales')}</div><div dir="ltr" data-testid="today-sales" className="text-3xl font-bold">{money(dash.data?.todaySales)}</div></div>
        <div className="rounded-2xl bg-white p-4 shadow"><div className="text-lg">⏳ {L('pendingDues')}</div><div dir="ltr" data-testid="pending-dues" className="text-3xl font-bold">{money(dash.data?.pendingDues)}</div></div>
      </section>

      {health.data?.aiMode === 'mock' && (
        <div role="alert" dir="ltr" className="rounded-2xl bg-amber-100 border-2 border-amber-500 p-3 text-sm text-amber-900">
          <b>AI_MODE=mock</b> is active on the API — microphone audio is ignored. Set <code>AI_MODE=real</code> in root <code>.env</code> and restart API &amp; workers.
        </div>
      )}

      <div className="flex flex-col items-center gap-2">
        <button data-testid="mic" onClick={() => speakCommand(null)} aria-label={L('tapToSpeak')}
          className={`h-44 w-44 rounded-full text-7xl text-white shadow-xl ${recording ? 'bg-red-600 pulse' : 'bg-emerald-700'}`}>{recording ? '⏹️' : '🎙️'}</button>
        <p className="text-xl font-bold">{recording ? `${L('tapToStop')} (${seconds}s)` : `${L('tapToSpeak')} · ${meta(lang).native}`}</p>
        {MOCK && (
          <form className="w-full flex gap-2" dir="ltr" onSubmit={(e) => { e.preventDefault(); sendTyped(); }}>
            <input data-testid="mock-text" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder='Mock mode: type a command, e.g. "Invoice Rs. 12000 to Ahmed for a sewing machine"' className="flex-1 h-14 rounded-xl border-2 border-slate-400 px-3 text-lg" />
            <button data-testid="mock-send" className="h-14 px-5 rounded-xl bg-emerald-700 text-white text-xl">Send</button>
          </form>
        )}
        {(banner || micError) && <p role="alert" className="text-xl text-red-700">⚠️ {banner || L('voiceError')}</p>}
      </div>

      <CommandCard cmd={cmd} lang={lang} recording={recording}
        onConfirm={() => act('confirm')} onCancel={() => act('cancel')} onChoose={(b) => act('choose', b)} onSpeakMissing={() => speakCommand(activeId)} onRetry={() => speakCommand(null)} />

      <section aria-label={L('history')} className="flex flex-col gap-2">
        <h2 className="text-xl font-bold">🕘 {L('history')}</h2>
        {(hist.data || []).map((c) => (
          <button key={c.id} data-testid="history-row" onClick={() => setActiveId(c.id)} className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow text-start">
            <span className="text-3xl">{BADGE[c.status] || '•'}</span>
            <span dir="auto" className="flex-1 truncate text-lg">{c.transcript || '…'}</span>
          </button>
        ))}
      </section>
    </main>
  );
}
