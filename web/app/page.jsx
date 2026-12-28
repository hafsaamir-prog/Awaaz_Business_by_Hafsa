'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Keypad from '../components/Keypad';
import { api, setSession } from '../lib/api';
import { t } from '../lib/i18n';

export default function Login() {
  const router = useRouter();
  const [role, setRole] = useState('owner');
  const [phase, setPhase] = useState('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const L = (k) => t('ur', k);

  async function sendCode() {
    setErr('');
    try { await api('/api/auth/otp/request', { method: 'POST', body: { phone, role } }); setPhase('code'); }
    catch (e) { setErr(e.status === 429 ? '⏳' : '⚠️'); }
  }
  async function verify() {
    setErr('');
    try {
      const r = await api('/api/auth/otp/verify', { method: 'POST', body: { phone, role, code } });
      setSession({ accessToken: r.accessToken, refreshToken: r.refreshToken, user: r.user });
      router.push(role === 'customer' ? '/customer' : r.user.onboarded ? '/owner' : '/onboarding');
    } catch { setErr('⚠️'); setCode(''); }
  }

  return (
    <main className="mx-auto max-w-md p-6 flex flex-col items-center gap-6">
      <div className="text-6xl mt-6" aria-hidden>🎙️</div>
      <h1 className="text-3xl font-bold">آواز بزنس</h1>

      {phase === 'phone' ? (
        <>
          <label className="text-xl flex items-center gap-2">📱 {L('phone')}</label>
          <Keypad value={phone} onChange={setPhone} max={13} testid="phone" />
          <button data-testid="send-code" disabled={phone.length < 10} onClick={sendCode} className="w-full h-16 rounded-2xl bg-emerald-700 text-white text-2xl disabled:opacity-40">{L('sendCode')} ➜</button>
          <button data-testid="role-toggle" onClick={() => setRole(role === 'owner' ? 'customer' : 'owner')} className="text-lg underline text-slate-600">
            {role === 'owner' ? `🛍️ ${L('iAmCustomer')}` : `🏪 ${L('iAmOwner')}`}
          </button>
        </>
      ) : (
        <>
          <label className="text-xl flex items-center gap-2">🔢 {L('code')}</label>
          <Keypad value={code} onChange={setCode} max={6} testid="code" />
          <button data-testid="verify" disabled={code.length !== 6} onClick={verify} className="w-full h-16 rounded-2xl bg-emerald-700 text-white text-2xl disabled:opacity-40">{L('login')} ✔</button>
        </>
      )}
      {err && <p role="alert" className="text-3xl">{err}</p>}
    </main>
  );
}
