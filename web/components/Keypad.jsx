'use client';
// On-screen number pad: login needs digits, and nothing else is ever typed.
export default function Keypad({ value, onChange, max, testid }) {
  const press = (d) => value.length < max && onChange(value + d);
  return (
    <div className="w-full max-w-xs mx-auto">
      <div dir="ltr" data-testid={`${testid}-display`} className="mb-4 h-16 rounded-2xl bg-white border-2 border-emerald-700 text-3xl tracking-widest flex items-center justify-center font-mono">
        {value || <span className="text-slate-300">{'•'.repeat(Math.min(max, 6))}</span>}
      </div>
      <div dir="ltr" className="grid grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} onClick={() => press(d)} className="h-16 rounded-2xl bg-white shadow text-2xl font-semibold active:bg-emerald-100">{d}</button>
        ))}
        <button onClick={() => onChange('')} aria-label="clear" className="h-16 rounded-2xl bg-slate-200 text-xl">C</button>
        <button onClick={() => press('0')} className="h-16 rounded-2xl bg-white shadow text-2xl font-semibold active:bg-emerald-100">0</button>
        <button onClick={() => onChange(value.slice(0, -1))} aria-label="backspace" className="h-16 rounded-2xl bg-slate-200 text-xl">⌫</button>
      </div>
    </div>
  );
}
