import React, { useEffect, useMemo, useState } from 'react';
import type { ToastMessage } from './Toast';
import { kgToLbs, pricePerLbToPerKg } from '../utils/units';

// ─── API types (GET/PUT /buyer-pricing/credits/po/{po_id}) ───────────────────

interface CreditLine {
  id: number;
  po_item_id: number;
  bpl_item_id: number | null;
  bpl_piece_id: number | null;
  weight_kg: number;
  credit_per_lb: number;
  credit_amount: number;
  reason_code: string;
  notes: string | null;
}

interface Piece {
  bpl_piece_id: number;
  piece_number: number;
  weight_kg: number;
  credit: CreditLine | null;
}

interface Box {
  bpl_item_id: number;
  box_number: number;
  net_weight_kg: number | null;
  weight_range_from_kg: number | null;
  weight_range_to_kg: number | null;
  credit_level: 'piece' | 'box';
  credit: CreditLine | null;
  pieces: Piece[];
}

interface Item {
  po_item_id: number;
  fish_name: string;
  cut_name: string;
  grade_name: string;
  fish_size: string | null;
  vendor_price_per_kg: number;
  commission_per_kg: number;
  invoice_weight_kg: number;
  buyer_price_per_lb: number | null;
  fulfilled_weight_kg: number | null;
  bpl_weight_kg: number | null;
  credit_eligible: boolean;
  credit_level: 'item' | null;
  credit: CreditLine | null;
  boxes: Box[];
  vendor_invoice: number;
}

interface Bpl {
  bpl_id: number;
  status: string;
  invoice_number: string | null;
  air_way_bill: string | null;
  packed_date: string | null;
  uploaded_file_name: string | null;
}

interface CreditResponse {
  po: {
    po_id: number; po_number: string; po_status: string; port_code: string;
    estimate_number: string; company_name: string; vendor_code: string; vendor_name: string;
  };
  bpls: Bpl[];
  can_edit: boolean;
  blocked_reason: string | null;
  credit: {
    id: number; status: 'draft' | 'submitted' | 'sent'; notes: string | null;
    submitted_by: string | null; submitted_at: string | null;
  } | null;
  items: Item[];
  totals: { vendor_invoice: number };
  /** Present on submit / resend: result of emailing the credit note to the owner */
  email?: { sent: boolean; message: string };
}

// ─── Local edit state ────────────────────────────────────────────────────────

/** One creditable target: a fish, a range-mode box, or a whole product. */
interface Target {
  key: string;
  po_item_id: number;
  bpl_item_id: number | null;
  bpl_piece_id: number | null;
  weight_kg: number;
}

interface Edit { rate: string; reason: string; }

const REASONS: { code: string; label: string }[] = [
  { code: 'grade_downgrade', label: 'Grade downgrade' },
  { code: 'soft_flesh',      label: 'Soft flesh' },
  { code: 'bruising',        label: 'Bruising' },
  { code: 'temperature',     label: 'Temperature' },
  { code: 'parasites',       label: 'Parasites' },
  { code: 'discoloration',   label: 'Discoloration' },
  { code: 'short_weight',    label: 'Short weight' },
  { code: 'other',           label: 'Other' },
];
const DEFAULT_REASON = 'grade_downgrade';

const pieceKey = (id: number) => `p:${id}`;
const boxKey = (id: number) => `b:${id}`;
const itemKey = (id: number) => `i:${id}`;

const money = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kg = (v: number | null | undefined) => v == null ? '-' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
const lbs = (vKg: number) => kgToLbs(vKg).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Same rounding as the server: credit_per_lb × weight in lbs, half-up to the cent.
 *  toPrecision strips float noise (e.g. 5071.4999… → 5071.5) so we match the server's Decimal math. */
const creditAmount = (rate: number, weightKg: number) =>
  Math.round(Number((rate * kgToLbs(weightKg) * 100).toPrecision(12))) / 100;

function targetsFor(item: Item): Target[] {
  if (item.boxes.length === 0) {
    return [{ key: itemKey(item.po_item_id), po_item_id: item.po_item_id, bpl_item_id: null, bpl_piece_id: null,
              weight_kg: Number(item.fulfilled_weight_kg ?? 0) }];
  }
  return item.boxes.flatMap((box): Target[] => box.pieces.length > 0
    ? box.pieces.map(p => ({ key: pieceKey(p.bpl_piece_id), po_item_id: item.po_item_id, bpl_item_id: box.bpl_item_id,
                             bpl_piece_id: p.bpl_piece_id, weight_kg: Number(p.weight_kg) }))
    : [{ key: boxKey(box.bpl_item_id), po_item_id: item.po_item_id, bpl_item_id: box.bpl_item_id, bpl_piece_id: null,
         weight_kg: Number(box.net_weight_kg ?? 0) }]);
}

function editsFrom(data: CreditResponse): Record<string, Edit> {
  const out: Record<string, Edit> = {};
  const add = (key: string, line: CreditLine | null) => {
    if (line) out[key] = { rate: String(Number(line.credit_per_lb)), reason: line.reason_code };
  };
  for (const item of data.items) {
    add(itemKey(item.po_item_id), item.credit);
    for (const box of item.boxes) {
      add(boxKey(box.bpl_item_id), box.credit);
      for (const p of box.pieces) add(pieceKey(p.bpl_piece_id), p.credit);
    }
  }
  return out;
}

/** Vendor price after commission - what the credit note shows as the vendor's price. */
const netPricePerKg = (item: Item) => Number(item.vendor_price_per_kg) - Number(item.commission_per_kg || 0);

/** Validation message for a rate on an item, or null if fine. */
function rateError(rate: number, item: Item): string | null {
  if (item.buyer_price_per_lb != null && rate > Number(item.buyer_price_per_lb)) {
    return `Exceeds sold price $${money(Number(item.buyer_price_per_lb))}/lb`;
  }
  if (pricePerLbToPerKg(rate) > netPricePerKg(item)) {
    return `Exceeds vendor price $${money(netPricePerKg(item))}/kg`;
  }
  return null;
}

// ─── Component ───────────────────────────────────────────────────────────────

interface CreditDialogProps {
  poId: number;
  apiBaseUrl: string;
  /** changed = credits were saved/submitted/deleted, so the report should reload.
   *  result = outcome of the action that closed the dialog, shown as a toast by the parent. */
  onClose: (changed: boolean, result?: ToastMessage) => void;
}

const ACTOR = 'Admin';

const CreditDialog: React.FC<CreditDialogProps> = ({ poId, apiBaseUrl, onClose }) => {
  const url = `${apiBaseUrl}/buyer-pricing/credits/po/${poId}`;
  const [data, setData] = useState<CreditResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [notes, setNotes] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  // Per-product bulk-apply inputs
  const [bulk, setBulk] = useState<Record<number, Edit>>({});

  const applyResponse = (d: CreditResponse) => {
    setData(d);
    setEdits(editsFrom(d));
    setNotes(d.credit?.notes ?? '');
    setDirty(false);
  };

  useEffect(() => {
    fetch(url)
      .then(async r => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.detail || 'Failed to load');
        applyResponse(d);
      })
      .catch(e => setLoadError(e.message));
  }, [url]);

  const editable = !!data?.can_edit;

  const setEdit = (key: string, patch: Partial<Edit>) => {
    setEdits(prev => {
      const cur = prev[key] ?? { rate: '', reason: DEFAULT_REASON };
      return { ...prev, [key]: { ...cur, ...patch } };
    });
    setDirty(true);
  };

  const applyTo = (targets: Target[], e: Edit) => {
    setEdits(prev => {
      const next = { ...prev };
      for (const t of targets) {
        if (e.rate === '') delete next[t.key];
        else next[t.key] = { ...e };
      }
      return next;
    });
    setDirty(true);
  };

  // All creditable targets with their item, for totals + payload
  const allTargets = useMemo(() => (data?.items ?? [])
    .filter(i => i.credit_eligible)
    .flatMap(item => targetsFor(item).map(t => ({ t, item }))), [data]);

  const lines = allTargets
    .map(({ t, item }) => {
      const e = edits[t.key];
      const rate = e ? parseFloat(e.rate) : NaN;
      return { t, item, e, rate };
    })
    .filter(x => x.e && !isNaN(x.rate) && x.rate > 0);

  const errors = lines.filter(x => rateError(x.rate, x.item) || x.t.weight_kg <= 0);
  const totalCredit = lines.reduce((s, x) => s + creditAmount(x.rate, x.t.weight_kg), 0);
  const creditedKg = lines.reduce((s, x) => s + x.t.weight_kg, 0);
  const vendorInvoice = Number(data?.totals.vendor_invoice ?? 0);
  // Commission is on the full invoiced weight and is not reduced by the credit
  const totalCommission = (data?.items ?? []).reduce((s, i) =>
    s + Math.round(Number(i.commission_per_kg || 0) * Number(i.invoice_weight_kg || 0) * 100) / 100, 0);
  const payVendor = vendorInvoice - totalCommission - totalCredit;

  const call = async (method: string, path = '', body?: object) => {
    const r = await fetch(url + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const d = await r.json();
    if (!r.ok) throw new Error(typeof d.detail === 'string' ? d.detail : 'Request failed');
    return d;
  };

  const save = async (): Promise<boolean> => {
    const payload = {
      actor_name: ACTOR,
      notes: notes || null,
      lines: lines.map(x => ({
        po_item_id: x.t.po_item_id,
        bpl_item_id: x.t.bpl_item_id,
        bpl_piece_id: x.t.bpl_piece_id,
        credit_per_lb: x.rate,
        reason_code: x.e!.reason,
      })),
    };
    const d = await call('PUT', '', payload);
    applyResponse(d);
    setChanged(true);
    return true;
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setMessage(null);
    try { await fn(); }
    catch (e: any) { setMessage({ type: 'error', text: e.message }); }
    finally { setBusy(false); }
  };

  const po = data?.po.po_number ?? `PO #${poId}`;

  // Successful actions close the dialog; the parent shows the result as a toast.
  // Failures keep it open with the error in the footer.
  const handleSave = () => run(async () => {
    await save();
    onClose(true, { type: 'success', text: `${po}: credit draft saved` });
  });

  const emailResult = (d: CreditResponse, prefix: string): ToastMessage => d.email?.sent
    ? { type: 'success', text: `${prefix}. ${d.email.message}` }
    : { type: 'error', text: `${prefix}, but ${d.email?.message ?? 'the owner email was not sent'}. Open Credits and click "Email owner" to retry.` };

  const handleSubmit = () => run(async () => {
    if (dirty) await save();
    const d: CreditResponse = await call('POST', '/submit', { actor_name: ACTOR });
    onClose(true, emailResult(d, `${po}: credit of $${money(totalCredit)} submitted`));
  });

  const handleEmail = () => run(async () => {
    const d: CreditResponse = await call('POST', '/email');
    onClose(changed, emailResult(d, `${po}: credit note resent`));
  });

  const handleReopen = () => run(async () => {
    applyResponse(await call('POST', '/reopen', { actor_name: ACTOR }));
    setChanged(true);
    setMessage({ type: 'ok', text: 'Reopened for editing' });
  });

  const handleDiscard = () => run(async () => {
    setConfirmDiscard(false);
    await call('DELETE');
    onClose(true, { type: 'success', text: `${po}: credit draft discarded` });
  });

  const requestClose = () => {
    if (busy) return;
    if (dirty && editable && !confirmClose) { setConfirmClose(true); return; }
    onClose(changed);
  };

  // In-dialog success notes (e.g. after Reopen) fade on their own; errors stay until the next action
  useEffect(() => {
    if (message?.type !== 'ok') return;
    const t = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(t);
  }, [message]);

  // Esc closes (with the same unsaved-changes guard as the × button)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') requestClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ─── Render helpers ────────────────────────────────────────────────────────

  const inputCls = 'w-20 text-right text-xs border border-gray-300 rounded px-1.5 py-1 focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:bg-gray-50 disabled:text-gray-500';
  const selectCls = 'text-xs border border-gray-300 rounded px-1 py-1 focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:bg-gray-50 disabled:text-gray-500';

  const creditCells = (t: Target, item: Item) => {
    const e = edits[t.key];
    const rate = e ? parseFloat(e.rate) : NaN;
    const has = !isNaN(rate) && rate > 0;
    const err = has ? rateError(rate, item) : null;
    // Credit is entered per lb; the vendor's price is shared per kg
    const creditPerKg = has ? pricePerLbToPerKg(rate) : 0;
    const netPerKg = netPricePerKg(item);
    const finalPerKg = netPerKg - creditPerKg;
    return (
      <>
        <td className="px-3 py-1.5 text-right">
          <input type="number" min="0" step="0.01" placeholder="0.00"
            className={`${inputCls} ${err ? 'border-red-400 bg-red-50' : ''}`}
            disabled={!editable} value={e?.rate ?? ''} title={err ?? undefined}
            onChange={ev => setEdit(t.key, { rate: ev.target.value })} />
          {has && <div className="text-[10.5px] text-gray-400 tabular-nums mt-0.5">= ${money(creditPerKg)}/kg</div>}
        </td>
        <td className="px-3 py-1.5 text-right tabular-nums">
          {has ? (
            <span title={`Vendor $${money(netPerKg)}/kg (after commission) - credit $${money(creditPerKg)}/kg`}>
              <span className="text-gray-400 line-through mr-1.5">${money(netPerKg)}</span>
              <span className="font-semibold text-gray-800">${money(finalPerKg)}</span>
            </span>
          ) : <span className="text-gray-400">${money(netPerKg)}</span>}
        </td>
        <td className="px-3 py-1.5">
          <select className={selectCls} disabled={!editable || !has} value={e?.reason ?? DEFAULT_REASON}
            onChange={ev => setEdit(t.key, { reason: ev.target.value })}>
            {REASONS.map(r => <option key={r.code} value={r.code}>{r.label}</option>)}
          </select>
        </td>
        <td className={`px-3 py-1.5 text-right tabular-nums font-semibold ${err ? 'text-red-600' : 'text-rose-700'}`}>
          {err ? <span className="text-[11px] font-medium">{err}</span>
            : has ? `-$${money(creditAmount(rate, t.weight_kg))}` : ''}
        </td>
      </>
    );
  };

  const colHead = (
    <tr className="text-[11px] uppercase tracking-wide text-gray-500 bg-gray-50">
      <th className="px-3 py-1.5 text-left font-medium">Fish</th>
      <th className="px-3 py-1.5 text-right font-medium">Kg</th>
      <th className="px-3 py-1.5 text-right font-medium">Lbs</th>
      <th className="px-3 py-1.5 text-right font-medium">Credit $/lb</th>
      <th className="px-3 py-1.5 text-right font-medium" title="Vendor price after commission and credit, as shown on the credit note">Final $/kg</th>
      <th className="px-3 py-1.5 text-left font-medium">Reason</th>
      <th className="px-3 py-1.5 text-right font-medium">Credit</th>
    </tr>
  );

  const renderItem = (item: Item) => {
    const targets = targetsFor(item);
    const b = bulk[item.po_item_id] ?? { rate: '', reason: DEFAULT_REASON };
    const mismatch = item.bpl_weight_kg != null && item.fulfilled_weight_kg != null
      && Math.abs(Number(item.bpl_weight_kg) - Number(item.fulfilled_weight_kg)) > 0.5;
    const itemCredit = targets.reduce((s, t) => {
      const e = edits[t.key]; const r = e ? parseFloat(e.rate) : NaN;
      return !isNaN(r) && r > 0 ? s + creditAmount(r, t.weight_kg) : s;
    }, 0);

    return (
      <div key={item.po_item_id} className="border border-gray-200 rounded-lg overflow-hidden">
        {/* Product header - mirrors the estimate PDF banner */}
        <div className="bg-[#0A3D5C] text-white px-4 py-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
          <span className="font-semibold">{item.fish_name}</span>
          <span className="text-blue-100">{item.grade_name} / {item.cut_name}{item.fish_size ? ` · ${item.fish_size}` : ''}</span>
          <span className="text-blue-100">Sold <b className="text-white">{item.buyer_price_per_lb != null ? `$${money(Number(item.buyer_price_per_lb))}/lb` : '-'}</b></span>
          <span className="text-blue-100">Vendor <b className="text-white">${money(Number(item.vendor_price_per_kg))}/kg</b></span>
          {Number(item.commission_per_kg) > 0 && (
            <span className="text-blue-100" title="Credit note shows the vendor price after commission, without naming it">
              Commission <b className="text-white">${money(Number(item.commission_per_kg))}/kg</b> → net <b className="text-white">${money(netPricePerKg(item))}/kg</b>
            </span>
          )}
          <span className="text-blue-100">BPL <b className="text-white">{kg(item.bpl_weight_kg)} kg</b></span>
          {itemCredit > 0 && <span className="ml-auto font-semibold text-rose-200">Credit -${money(itemCredit)}</span>}
        </div>

        {mismatch && (
          <div className="px-4 py-1.5 text-xs bg-amber-50 text-amber-800 border-b border-amber-200">
            BPL weight ({kg(item.bpl_weight_kg)} kg) differs from the vendor's fulfilled weight ({kg(item.fulfilled_weight_kg)} kg).
            Invoices use the fulfilled weight; credits use each fish's BPL weight.
          </div>
        )}

        {!item.credit_eligible ? (
          <div className="px-4 py-3 text-xs text-gray-500 bg-gray-50">
            {item.fish_name} is not eligible for credits - enable it in Admin → Products → Fish Species.
          </div>
        ) : (
          <>
            {editable && (
              <div className="flex flex-wrap items-center gap-2 px-4 py-2 bg-blue-50/60 border-b border-gray-200 text-xs">
                <span className="text-gray-600 font-medium">Apply to all fish:</span>
                <input type="number" min="0" step="0.01" placeholder="$/lb" className={inputCls} value={b.rate}
                  onChange={ev => setBulk(prev => ({ ...prev, [item.po_item_id]: { ...b, rate: ev.target.value } }))} />
                <select className={selectCls} value={b.reason}
                  onChange={ev => setBulk(prev => ({ ...prev, [item.po_item_id]: { ...b, reason: ev.target.value } }))}>
                  {REASONS.map(r => <option key={r.code} value={r.code}>{r.label}</option>)}
                </select>
                <button className="px-2.5 py-1 rounded bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-40"
                  disabled={b.rate === ''} onClick={() => applyTo(targets, b)}>Apply to all</button>
                <button className="px-2.5 py-1 rounded border border-gray-300 text-gray-600 hover:bg-white"
                  onClick={() => applyTo(targets, { rate: '', reason: DEFAULT_REASON })}>Clear all</button>
                {item.boxes.length > 0 && (
                  <span className="text-gray-400">or use "Apply to box" on a box below</span>
                )}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>{colHead}</thead>
                <tbody>
                  {item.boxes.length === 0 && (() => {
                    const t = targets[0];
                    return (
                      <tr className="border-t border-gray-100">
                        <td className="px-3 py-1.5 text-gray-700">
                          Whole product <span className="text-xs text-gray-400">(uploaded BPL - no per-fish weights)</span>
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{kg(t.weight_kg)}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-gray-500">{lbs(t.weight_kg)}</td>
                        {creditCells(t, item)}
                      </tr>
                    );
                  })()}

                  {item.boxes.map(box => {
                    const boxTargets = targets.filter(t => t.bpl_item_id === box.bpl_item_id);
                    return (
                      <React.Fragment key={box.bpl_item_id}>
                        <tr className="bg-gray-50/80 border-t border-gray-200">
                          <td colSpan={7} className="px-3 py-1 text-xs">
                            <div className="flex items-center gap-3">
                              <span className="font-semibold text-gray-700">Box {box.box_number}</span>
                              <span className="text-gray-500">
                                {box.pieces.length > 0 ? `${box.pieces.length} fish` : 'range box'} · {kg(box.net_weight_kg)} kg
                                {box.weight_range_from_kg != null && ` · ${kg(box.weight_range_from_kg)}-${kg(box.weight_range_to_kg)} kg/fish`}
                              </span>
                              {editable && (
                                <button className="ml-auto px-2 py-0.5 rounded border border-blue-200 text-blue-700 bg-white hover:bg-blue-50 disabled:opacity-40"
                                  disabled={b.rate === ''} title={b.rate === '' ? 'Enter a $/lb in "Apply to all fish" first' : undefined}
                                  onClick={() => applyTo(boxTargets, b)}>
                                  Apply {b.rate ? `$${b.rate}/lb` : ''} to box
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {box.pieces.length > 0 ? box.pieces.map(p => {
                          const t = boxTargets.find(x => x.bpl_piece_id === p.bpl_piece_id)!;
                          return (
                            <tr key={p.bpl_piece_id} className="border-t border-gray-100 hover:bg-blue-50/30">
                              <td className="px-3 py-1.5 pl-6 text-gray-700">#{p.piece_number}</td>
                              <td className="px-3 py-1.5 text-right tabular-nums">{kg(p.weight_kg)}</td>
                              <td className="px-3 py-1.5 text-right tabular-nums text-gray-500">{lbs(Number(p.weight_kg))}</td>
                              {creditCells(t, item)}
                            </tr>
                          );
                        }) : (
                          <tr className="border-t border-gray-100 hover:bg-blue-50/30">
                            <td className="px-3 py-1.5 pl-6 text-gray-500 text-xs">Whole box</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{kg(box.net_weight_kg)}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-gray-500">{lbs(Number(box.net_weight_kg ?? 0))}</td>
                            {creditCells(boxTargets[0], item)}
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    );
  };

  // ─── Layout ────────────────────────────────────────────────────────────────

  const status = data?.credit?.status;
  const statusChip = status && (
    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
      status === 'draft' ? 'bg-amber-100 text-amber-800'
        : status === 'submitted' ? 'bg-blue-100 text-blue-800' : 'bg-green-100 text-green-800'}`}>
      {status === 'draft' ? 'Draft' : status === 'submitted' ? 'Submitted' : 'Sent'}
    </span>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="bg-white rounded-xl shadow-2xl w-[94vw] max-w-6xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between px-6 py-4 border-b border-gray-200">
          <div>
            <h2 className="text-lg font-bold text-gray-800 flex items-center gap-3">
              Credits - {data?.po.po_number ?? `PO #${poId}`} {statusChip}
            </h2>
            {data && (
              <p className="text-sm text-gray-500 mt-0.5">
                {data.po.company_name} · Est {data.po.estimate_number} · Vendor {data.po.vendor_name} ({data.po.vendor_code})
              </p>
            )}
            {data && data.bpls.map(bpl => (
              <p key={bpl.bpl_id} className="text-xs text-gray-500 mt-1 flex flex-wrap gap-x-4">
                <span>BPL <b className="text-gray-700">{bpl.status}</b></span>
                {bpl.invoice_number && <span>Invoice <b className="text-gray-700">{bpl.invoice_number}</b></span>}
                {bpl.air_way_bill && <span>AWB <b className="text-gray-700">{bpl.air_way_bill}</b></span>}
                {bpl.packed_date && <span>Packed <b className="text-gray-700">{bpl.packed_date}</b></span>}
                {bpl.uploaded_file_name && <span>File <b className="text-gray-700">{bpl.uploaded_file_name}</b></span>}
              </p>
            ))}
          </div>
          <button onClick={requestClose} className="text-gray-400 hover:text-gray-600 text-2xl leading-none px-2">×</button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {loadError && <div className="text-center text-red-600 py-12 text-sm">{loadError}</div>}
          {!data && !loadError && <div className="text-center text-gray-400 py-12 text-sm">Loading BPL…</div>}

          {data && (
            <>
              {data.blocked_reason && (
                <div className="px-4 py-2 rounded-lg bg-gray-100 text-gray-700 text-sm">
                  Credits can't be applied: {data.blocked_reason}. {data.bpls.length > 0 && 'Showing the BPL read-only.'}
                </div>
              )}
              {status === 'submitted' && (
                <div className="px-4 py-2 rounded-lg bg-blue-50 text-blue-800 text-sm">
                  Submitted{data.credit?.submitted_by ? ` by ${data.credit.submitted_by}` : ''}
                  {data.credit?.submitted_at ? ` on ${new Date(data.credit.submitted_at).toLocaleString()}` : ''}.
                  Reopen to make changes.
                </div>
              )}

              {data.items.map(renderItem)}

              {(editable || notes) && (
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Notes for the vendor</label>
                  <textarea rows={2} disabled={!editable} value={notes}
                    onChange={e => { setNotes(e.target.value); setDirty(true); }}
                    placeholder="e.g. Graded at receiving on Dec 22 - soft flesh on 3 fish"
                    className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-400 disabled:bg-gray-50" />
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer: live totals + actions */}
        {data && (
          <div className="border-t border-gray-200 px-6 py-3 flex flex-wrap items-center gap-x-6 gap-y-2">
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span className="text-gray-500">Credited <b className="text-gray-800 tabular-nums">{lines.length}</b> · <b className="text-gray-800 tabular-nums">{lbs(creditedKg)}</b> lbs</span>
              <span className="text-gray-500">Total credit <b className="text-rose-700 tabular-nums">-${money(totalCredit)}</b></span>
              <span className="text-gray-500" title="Vendor invoice - commission - credit">
                Invoice <b className="text-gray-800 tabular-nums">${money(vendorInvoice)}</b>
                {totalCommission > 0 && <> - comm. <b className="text-violet-700 tabular-nums">${money(totalCommission)}</b></>}
                {' '}- credit <b className="text-rose-700 tabular-nums">${money(totalCredit)}</b>
                {' = '}Pay vendor <b className="text-gray-900 tabular-nums">${money(payVendor)}</b></span>
              <span className="text-xs text-gray-400 self-center">Same $ is credited to the buyer and charged back to the vendor.</span>
            </div>

            <div className="ml-auto flex items-center gap-2">
              {message && (
                <span className={`text-xs ${message.type === 'error' ? 'text-red-600' : 'text-green-700'}`}>{message.text}</span>
              )}
              {editable && status === 'draft' && !confirmDiscard && (
                <button className="px-3 py-1.5 text-sm rounded-lg text-red-600 hover:bg-red-50" disabled={busy}
                  onClick={() => setConfirmDiscard(true)}>Discard draft</button>
              )}
              {confirmDiscard && (
                <span className="flex items-center gap-1 text-xs text-red-700">
                  Discard all credits on this PO?
                  <button className="px-2 py-1 rounded bg-red-600 text-white" disabled={busy} onClick={handleDiscard}>Discard</button>
                  <button className="px-2 py-1 rounded border border-gray-300 text-gray-600" onClick={() => setConfirmDiscard(false)}>Keep</button>
                </span>
              )}
              {status === 'submitted' && (
                <>
                  <button className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50" disabled={busy}
                    onClick={handleEmail} title="Email the credit note PDF to the owner again">
                    {busy ? 'Sending…' : 'Email owner'}
                  </button>
                  <button className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50" disabled={busy}
                    onClick={handleReopen}>Reopen</button>
                </>
              )}
              {editable && (
                <>
                  <button className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                    disabled={busy || !dirty || errors.length > 0} onClick={handleSave}>
                    {busy ? 'Saving…' : 'Save draft'}
                  </button>
                  <button className="px-4 py-1.5 text-sm rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-40"
                    disabled={busy || lines.length === 0 || errors.length > 0} onClick={handleSubmit}
                    title={errors.length > 0 ? 'Fix the highlighted credits first' : undefined}>
                    Submit credit
                  </button>
                </>
              )}
              {confirmClose ? (
                <span className="flex items-center gap-1 text-xs text-amber-800">
                  Unsaved changes.
                  <button className="px-2 py-1 rounded border border-gray-300 text-gray-700" onClick={() => onClose(changed)}>Close anyway</button>
                  <button className="px-2 py-1 rounded bg-blue-600 text-white" onClick={() => setConfirmClose(false)}>Keep editing</button>
                </span>
              ) : (
                <button className="px-3 py-1.5 text-sm rounded-lg text-gray-600 hover:bg-gray-100" onClick={requestClose}>Close</button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CreditDialog;
