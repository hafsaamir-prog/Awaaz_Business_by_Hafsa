'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, getSession, setSession } from '../../lib/api';
import { LANGS, t } from '../../lib/i18n';
import { useRecorder } from '../../lib/useRecorder';

// Onboarding asks only two things: the language (each shown in its OWN script) and the business name (spoken).
export default function Onboarding() {
  const router = useRouter();
  const [lang, setLang] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const { recording, start, stop } = useRecorder();
  const L = (k) => t(lang || 'ur', k);
  const MOCK = !!process.env.NEXT_PUBLIC_ENABLE_MOCK;
  const [typed, setTyped] = useState('');

  // Mock mode (no speech model): the business name is typed instead of spoken.
  async function sendTyped() {
    if (!typed.trim()) return;
    setErr(''); setBusy(true);
    try {
      const form = new FormData();
      form.set('language', lang);
      form.set('mockText', typed.trim());
      const r = await api('/api/owner/onboarding', { method: 'POST', form });
      const s = getSession();
      setSession({ ...s, user: { ...s.user, language: r.language, businessName: r.businessName, onboarded: true } });
      router.push('/owner');
    } catch { setErr('🔁'); } finally { setBusy(false); }
  }

  function audioExt(blob) {
    const t = String(blob?.type || '').toLowerCase();
    if (t.includes('ogg')) return 'ogg';
    if (t.includes('mp4') || t.includes('m4a')) return 'm4a';
    if (t.includes('wav')) return 'wav';
    return 'webm';
  }

  async function speakName() {
    if (recording) return stop();
    setErr('');
    const blob = await start();
    if (!blob) return setErr(L('voiceError'));
    setBusy(true);
    try {
      const form = new FormData();
      form.set('language', lang);
      form.set('audio', blob, `name.${audioExt(blob)}`);
      if (process.env.NEXT_PUBLIC_MOCK_TRANSCRIPT) form.set('mockText', process.env.NEXT_PUBLIC_BUSINESS_NAME || 'Demo Traders');
      const r = await api('/api/owner/onboarding', { method: 'POST', form });
      const s = getSession();
      setSession({ ...s, user: { ...s.user, language: r.language, businessName: r.businessName, onboarded: true } });
      router.push('/owner');
    } catch (e) {
      if (e?.code === 'VOICE_UNAVAILABLE') setErr(L('serverDown'));
      else if (e?.code === 'NAME_UNCLEAR') setErr(L('repeat'));
      else setErr(L('failed'));
    } finally { setBusy(false); }
  }

  return (
    <main className="mx-auto max-w-md p-6 flex flex-col items-center gap-6">
      {!lang ? (
        <>
          <h1 className="text-2xl font-bold">🌐 {t('ur', 'chooseLanguage')}</h1>
          <div className="grid grid-cols-1 gap-4 w-full">
            {LANGS.map((l) => (
              <button key={l.code} data-testid={`lang-${l.code}`} onClick={() => setLang(l.code)} className="h-20 rounded-2xl bg-white shadow text-3xl border-2 border-emerald-700 active:bg-emerald-100">{l.native}</button>
            ))}
          </div>
        </>
      ) : (
        <>
          <h1 className="text-2xl font-bold text-center">🏪 {L('sayBusinessName')}</h1>
          <button data-testid="mic" disabled={busy} onClick={speakName} aria-label={L('tapToSpeak')}
            className={`h-44 w-44 rounded-full text-7xl text-white ${recording ? 'bg-red-600 pulse' : 'bg-emerald-700'} disabled:opacity-50`}>{recording ? '⏹️' : '🎙️'}</button>
          <p className="text-xl">{recording ? L('tapToStop') : L('tapToSpeak')}</p>
          {MOCK && (
            <form className="w-full flex gap-2" onSubmit={(e) => { e.preventDefault(); sendTyped(); }}>
              <input data-testid="mock-name" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Mock mode: type business name" className="flex-1 h-14 rounded-xl border-2 border-slate-400 px-3 text-xl" />
              <button data-testid="mock-name-send" disabled={busy} className="h-14 px-5 rounded-xl bg-emerald-700 text-white text-xl">OK</button>
            </form>
          )}
          {err && <p role="alert" className="text-xl text-red-700 text-center">⚠️ {err}</p>}
        </>
      )}
    </main>
  );
}
