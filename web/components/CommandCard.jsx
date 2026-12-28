'use client';
import { meta, t } from '../lib/i18n';

const money = (n) => `Rs. ${Number(n || 0).toLocaleString('en-PK')}`;
const ICON = { create_invoice: '🧾', record_payment: '💰', add_stock: '📦', set_price: '🏷️', add_customer: '👤', send_reminder: '🔔', apply_discount: '✂️', query_sales: '📈', query_dues: '⏳', query_best_customer: '🏆', query_stock: '📋' };

// What the owner sees BEFORE anything runs: original words + icons + numbers. Confirm / Cancel are huge.
function SummaryRow({ s, L }) {
  return (
    <div className="flex items-center gap-4 rounded-2xl bg-emerald-50 p-4" data-testid="summary-row">
      <span className="text-5xl" aria-hidden>{s.icon}</span>
      <div className="flex-1 text-xl">
        <div className="font-bold">{L(s.type)}</div>
        {s.customer && <div>👤 {s.customer}</div>}
        {s.product && <div>📦 {s.product}</div>}
        {s.items?.map((i, k) => <div key={k}>{i.name} × {i.quantity}</div>)}
        {s.period && <div>📅 {L(s.period)}</div>}
      </div>
      {s.amount != null && <div dir="ltr" className="text-3xl font-bold">{money(s.amount)}</div>}
      {s.quantity != null && <div dir="ltr" className="text-3xl font-bold">×{s.quantity}</div>}
      {s.price != null && <div dir="ltr" className="text-2xl font-bold">{money(s.price)}</div>}
    </div>
  );
}

function Result({ r, L }) {
  const d = r.data || {};
  return (
    <div className={`rounded-2xl p-4 text-xl ${r.ok ? 'bg-emerald-50' : 'bg-red-50'}`}>
      <div className="flex items-center gap-3"><span className="text-4xl">{r.ok ? '✅' : '⚠️'}</span><b>{L(r.type)}</b></div>
      {!r.ok && <p dir="auto" className="mt-1">{r.message}</p>}
      {r.ok && d.number && <p dir="ltr">{d.number} · {money(d.total ?? d.newTotal)}</p>}
      {r.ok && d.notified === true && <p>📲 {L('notified')}</p>}
      {r.ok && d.sales != null && <p dir="ltr" className="text-3xl font-bold">{money(d.sales)} <span className="text-lg">({d.invoices})</span></p>}
      {r.ok && d.totalDue != null && <div dir="ltr"><p className="text-3xl font-bold">{money(d.totalDue)}</p>{d.customers.slice(0, 5).map((c, i) => <p key={i}>{c.name} — {money(c.due)}</p>)}</div>}
      {r.ok && d.best !== undefined && <p className="text-3xl">🏆 {d.best ? `${d.best.name} — ${money(d.best.spent)}` : '—'}</p>}
      {r.ok && d.products && d.products.map((p, i) => <p dir="ltr" key={i}>📦 {p.name}: {p.stock}</p>)}
      {r.ok && d.applied?.map((a, i) => <p dir="ltr" key={i}>{a.number} · {L(a.status)} · {L('due')} {money(a.left)}</p>)}
    </div>
  );
}

export default function CommandCard({ cmd, lang, onConfirm, onCancel, onChoose, onSpeakMissing, onRetry, recording }) {
  const L = (k) => t(lang, k);
  if (!cmd) return null;
  const c = cmd.clarification;
  return (
    <section data-testid="command-card" data-status={cmd.status} className="rounded-3xl bg-white shadow-lg p-5 flex flex-col gap-4 overflow-hidden">
      {cmd.transcript && (
        <div className="text-lg text-slate-600 break-words [overflow-wrap:anywhere]">
          <span aria-hidden>🗣️</span> {L('youSaid')}
          {cmd.language && <span translate="no" className="mx-1 rounded bg-slate-100 px-2 py-0.5 text-sm text-slate-700">{meta(cmd.language).native}</span>}
          : <b dir="auto" translate="no">“{cmd.transcript}”</b>
        </div>
      )}

      {['listening', 'understanding'].includes(cmd.status) && (
        <p className="text-2xl flex items-center gap-3"><span className="animate-spin text-4xl">⏳</span>{L(cmd.status)}</p>
      )}

      {cmd.status === 'ready' && (
        <>
          {cmd.summary.map((s, i) => <SummaryRow key={i} s={s} L={L} />)}
          <div className="grid grid-cols-2 gap-4">
            <button data-testid="confirm" onClick={onConfirm} className="h-24 rounded-3xl bg-emerald-600 text-white text-3xl font-bold active:bg-emerald-800">✔ {L('confirm')}</button>
            <button data-testid="cancel" onClick={onCancel} className="h-24 rounded-3xl bg-red-600 text-white text-3xl font-bold active:bg-red-800">✖ {L('cancel')}</button>
          </div>
        </>
      )}

      {cmd.status === 'needs_input' && c?.kind === 'repeat' && (
        <div className="flex flex-col gap-3">
          <p className="text-2xl">🔁 {L('repeat')}</p>
          {onRetry && <button data-testid="retry-mic" onClick={onRetry} className={`h-20 rounded-3xl text-white text-3xl ${recording ? 'bg-red-600 pulse' : 'bg-emerald-700'}`}>{recording ? '⏹️' : '🎙️'}</button>}
        </div>
      )}
      {cmd.status === 'needs_input' && c?.kind === 'missing' && (
        <div className="flex flex-col gap-3 text-2xl">
          <p>❓ {L('sayMissing')} {c.fields.map((f) => L(f.field)).join('، ')}</p>
          <button data-testid="answer-mic" onClick={onSpeakMissing} className={`h-20 rounded-3xl text-white text-3xl ${recording ? 'bg-red-600 pulse' : 'bg-emerald-700'}`}>{recording ? '⏹️' : '🎙️'}</button>
        </div>
      )}
      {cmd.status === 'needs_input' && c?.kind === 'choose_customer' && (
        <div className="flex flex-col gap-3">
          <p className="text-2xl">👥 {L('chooseCustomer')}</p>
          {c.options.map((o) => (
            <button key={o.customerId} data-testid="choose-customer" onClick={() => onChoose({ customerId: o.customerId })} className="h-20 rounded-2xl bg-white border-2 border-emerald-700 text-2xl" dir="ltr">👤 {o.name} {o.phone && <span className="text-slate-500">· {o.phone}</span>}</button>
          ))}
        </div>
      )}
      {cmd.status === 'needs_input' && c?.kind === 'unknown_customer' && (
        <div className="flex flex-col gap-3">
          <p className="text-2xl">🆕 {L('addCustomerQ')} <b dir="auto">{c.name}</b></p>
          <div className="grid grid-cols-2 gap-4">
            <button data-testid="add-new" onClick={() => onChoose({ createNew: true })} className="h-20 rounded-2xl bg-emerald-600 text-white text-2xl">✔ {L('yes')}</button>
            <button onClick={onCancel} className="h-20 rounded-2xl bg-red-600 text-white text-2xl">✖ {L('no')}</button>
          </div>
        </div>
      )}

      {cmd.status === 'executing' && <p className="text-2xl flex items-center gap-3"><span className="animate-spin text-4xl">⏳</span>{L('understanding')}</p>}
      {['done', 'failed'].includes(cmd.status) && <div className="flex flex-col gap-3">{(cmd.results || []).map((r, i) => <Result key={i} r={r} L={L} />)}{cmd.status === 'failed' && !cmd.results?.length && <p className="text-2xl">❌ {cmd.error === 'ai_unavailable' || cmd.error === 'voice_unavailable' ? L('serverDown') : L('failed')}</p>}</div>}
      {cmd.status === 'unsupported' && <p className="text-2xl">🙏 {L('unsupported')}</p>}
      {cmd.status === 'expired' && <p className="text-2xl">⌛ {L('expired')}</p>}
      {cmd.status === 'cancelled' && <p className="text-2xl">✖ {L('cancel')}</p>}
    </section>
  );
}
