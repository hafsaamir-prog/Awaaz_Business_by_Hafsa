'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, clearSession, closeSocket, connectSocket, getSession } from '../../lib/api';
import { t } from '../../lib/i18n';

const money = (n) => `Rs. ${Number(n || 0).toLocaleString('en-PK')}`;
const date = (d) => new Date(d).toLocaleDateString('en-GB');
const TABS = [['invoices', '🧾'], ['payments', '💰'], ['reminders', '🔔'], ['notifications', '📨']];
const KIND_ICON = { invoice: '🧾', payment: '💰', reminder: '🔔', discount: '✂️' };

export default function Customer() {
  const router = useRouter();
  const qc = useQueryClient();
  const [ok, setOk] = useState(false);
  const [tab, setTab] = useState('invoices');
  const [toast, setToast] = useState(null);
  const L = (k) => t('ur', k);

  useEffect(() => { const s = getSession(); if (!s || s.user.role !== 'customer') router.replace('/'); else setOk(true); }, [router]);
  const q = useQuery({ queryKey: ['customer', tab], queryFn: () => api(`/api/customer/${tab}`), enabled: ok });

  // real-time notifications (simulated delivery inside the app: no SMS / WhatsApp is ever sent)
  useEffect(() => {
    if (!ok) return;
    const s = connectSocket();
    const on = (n) => { setToast(n); qc.invalidateQueries({ queryKey: ['customer'] }); setTimeout(() => setToast(null), 6000); };
    s?.on('notification', on);
    return () => s?.off('notification', on);
  }, [ok, qc]);

  if (!ok) return null;
  return (
    <main className="mx-auto max-w-md p-4 flex flex-col gap-4" dir="rtl">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">🛍️ {L('invoices')}</h1>
        <button onClick={() => { closeSocket(); clearSession(); router.replace('/'); }} className="h-12 w-12 rounded-full bg-slate-200 text-2xl" aria-label={L('logout')}>⎋</button>
      </header>
      {toast && <div role="status" data-testid="toast" className="rounded-2xl bg-amber-100 p-4 text-xl shadow">{KIND_ICON[toast.kind]} <b>{toast.businessName}</b> · {L('newNotification')}</div>}

      <nav className="grid grid-cols-4 gap-2">
        {TABS.map(([k, icon]) => <button key={k} data-testid={`tab-${k}`} onClick={() => setTab(k)} className={`h-16 rounded-2xl text-2xl ${tab === k ? 'bg-emerald-700 text-white' : 'bg-white shadow'}`} aria-label={L(k)}>{icon}</button>)}
      </nav>

      {q.data?.length === 0 && <p className="text-xl text-center text-slate-500">{L('noData')}</p>}
      {q.data?.map((r) => (
        <article key={r._id} data-testid={`${tab}-row`} className="rounded-2xl bg-white p-4 shadow text-lg" dir="ltr">
          <div className="flex justify-between font-bold"><span>{r.businessName}</span><span>{date(r.date || r.createdAt)}</span></div>
          {tab === 'invoices' && <><div>{r.number}</div><div className="text-2xl font-bold">{money(r.total)}</div><div dir="rtl">{L(r.status)} · {L('due')} {money(r.total - r.paid)}</div></>}
          {tab === 'payments' && <><div>{r.invoiceNumber}</div><div className="text-2xl font-bold">{money(r.amount)}</div></>}
          {tab === 'reminders' && <><div>{r.invoiceNumber}</div><div className="text-2xl font-bold">{money(r.amountDue)}</div></>}
          {tab === 'notifications' && <div>{KIND_ICON[r.kind]} {r.kind} {r.message?.number || ''}</div>}
        </article>
      ))}
    </main>
  );
}
