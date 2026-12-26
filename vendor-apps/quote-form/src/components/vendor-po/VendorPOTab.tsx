import React, { useState, useEffect, useCallback, useRef } from 'react';
import BPLForm from './BPLForm';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

/* ─── Types ─────────────────────────────────────── */

interface PurchaseOrder {
  id: number;
  po_number: string;
  quote_id: number;
  estimate_id: number;
  vendor_id: number;
  port_code: string;
  status: string;
  created_at: string;
  estimate_number: string;
  item_count: number;
  fulfilled_weight_kg?: number | null;
  fulfilled_weight_lbs?: number | null;
}

interface POItem {
  id: number;
  fish_name: string;
  cut_name: string;
  grade_name: string;
  fish_size: string | null;
  port_code: string;
  destination_name: string | null;
  price_per_kg: number;
  airfreight_per_kg: number;
  total_per_kg: number;
  order_weight_lbs: number;
  order_weight_kg: number;
  is_accepted?: string | null;
  fulfilled_weight_kg?: number | null;
  fulfilled_weight_lbs?: number | null;
}

interface PODetail extends PurchaseOrder {
  items: POItem[];
}

interface ExistingBPL {
  id: number;
  po_id: number;
  port_code: string;
  status: string;
  notes: string | null;
  invoice_number: string | null;
  air_way_bill: string | null;
  packed_date: string | null;
  expiry_date: string | null;
  boxes: {
    id: number;
    po_item_id: number;
    box_number: number;
    num_pieces: number;
    net_weight_kg: number;
    gross_weight_kg: number;
    weight_range_from_kg: number | null;
    weight_range_to_kg: number | null;
    fish_name: string;
    cut_name: string;
    grade_name: string;
    fish_size: string | null;
    pieces: { id: number; piece_number: number; weight_kg: number }[];
  }[];
}

interface VendorPOTabProps {
  vendorId: number;
  vendorName: string;
  vendorCode: string;
}

interface AuditEntry {
  id: number;
  po_id: number;
  from_status: string | null;
  to_status: string;
  actor_role: string;
  actor_name: string | null;
  actor_code: string | null;
  notes: string | null;
  created_at: string;
}

/* ─── Helpers ───────────────────────────────────── */

function getMonday(d: Date): Date {
  const date = new Date(d);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  date.setDate(diff);
  date.setHours(0, 0, 0, 0);
  return date;
}

function formatDate(d: Date): string {
  return d.toISOString().split('T')[0];
}

function formatWeekLabel(monday: Date): string {
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  return `${monday.toLocaleDateString('en-US', opts)} - ${sunday.toLocaleDateString('en-US', opts)}, ${monday.getFullYear()}`;
}

/** Group items by port_code, preserving order of first appearance */
function groupByPort(items: POItem[]): Map<string, POItem[]> {
  const map = new Map<string, POItem[]>();
  for (const item of items) {
    const arr = map.get(item.port_code) || [];
    arr.push(item);
    map.set(item.port_code, arr);
  }
  return map;
}

/* ─── Inline styles (bypass Tailwind v4 issues) ── */

const S = {
  th: (align: 'left' | 'right' = 'left'): React.CSSProperties => ({
    color: '#ffffff', border: '1px solid #6b7280', padding: '8px 10px',
    fontSize: '12px', fontWeight: 600, textAlign: align,
  }),
  td: (align: 'left' | 'right' = 'left'): React.CSSProperties => ({
    color: '#000000', border: '1px solid #e5e7eb', padding: '7px 10px', textAlign: align,
  }),
  portHeader: {
    backgroundColor: '#f0f9ff', borderTop: '2px solid #0A3D5C',
    padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    flexWrap: 'wrap' as const, gap: '8px',
  } as React.CSSProperties,
  checkbox: { width: '16px', height: '16px', cursor: 'pointer', accentColor: '#0A3D5C' },
  bplBtnActive: {
    padding: '6px 14px', backgroundColor: '#0A3D5C', color: '#fff', border: 'none',
    borderRadius: '5px', fontSize: '12px', fontWeight: 600, cursor: 'pointer',
  } as React.CSSProperties,
  bplBtnDisabled: {
    padding: '6px 14px', backgroundColor: '#e5e7eb', color: '#9ca3af', border: 'none',
    borderRadius: '5px', fontSize: '12px', fontWeight: 500, cursor: 'not-allowed',
  } as React.CSSProperties,
  bplBtnEdit: {
    padding: '6px 14px', backgroundColor: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe',
    borderRadius: '5px', fontSize: '12px', fontWeight: 500, cursor: 'pointer',
  } as React.CSSProperties,
  bplBtnSend: {
    padding: '6px 14px', backgroundColor: '#ecfdf5', color: '#059669', border: '1px solid #a7f3d0',
    borderRadius: '5px', fontSize: '12px', fontWeight: 600, cursor: 'pointer',
  } as React.CSSProperties,
  bplBtnSending: {
    padding: '6px 14px', backgroundColor: '#f3f4f6', color: '#9ca3af', border: '1px solid #e5e7eb',
    borderRadius: '5px', fontSize: '12px', fontWeight: 500, cursor: 'wait',
  } as React.CSSProperties,
  statusDot: (status: string): React.CSSProperties => ({
    display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', marginRight: '6px',
    backgroundColor: status === 'sent' ? '#059669' : status === 'completed' ? '#2563eb' : status === 'draft' ? '#f59e0b' : '#d1d5db',
  }),
  bplBadge: (status: string): React.CSSProperties => ({
    display: 'inline-flex', alignItems: 'center',
    padding: '2px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 600, marginLeft: '8px',
    backgroundColor: status === 'sent' ? '#d1fae5' : status === 'completed' ? '#dbeafe' : '#fef3c7',
    color: status === 'sent' ? '#065f46' : status === 'completed' ? '#1e40af' : '#92400e',
  }),
};


/* ─── Animations ────────────────────────────────── */
const PO_ANIM_ID = 'po-tab-animations';
if (typeof document !== 'undefined' && !document.getElementById(PO_ANIM_ID)) {
  const style = document.createElement('style');
  style.id = PO_ANIM_ID;
  style.textContent = `
    @keyframes poToastIn  { from { opacity: 0; transform: translateY(-10px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes poToastOut { from { opacity: 1; transform: translateY(0); } to { opacity: 0; transform: translateY(-10px); } }
    @keyframes poSpin     { to { transform: rotate(360deg); } }
    .port-toggle-track { transition: background-color 0.2s ease; }
    .port-toggle-thumb { transition: transform 0.2s ease; }
  `;
  document.head.appendChild(style);
}

/* ─── Component ─────────────────────────────────── */

const VendorPOTab: React.FC<VendorPOTabProps> = ({ vendorId, vendorName, vendorCode }) => {
  const [weekStart, setWeekStart] = useState<Date>(getMonday(new Date()));
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [selectedPO, setSelectedPO] = useState<PODetail | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // BPL state
  const [checkedItems, setCheckedItems] = useState<Set<number>>(new Set());
  const [coveredItemIds, setCoveredItemIds] = useState<Set<number>>(new Set());
  const [bplsByPort, setBplsByPort] = useState<Map<string, ExistingBPL>>(new Map());
  const [bplFormOpen, setBplFormOpen] = useState<{ portCode: string; items: POItem[]; existing: ExistingBPL | null } | null>(null);
  const [sendingBPL, setSendingBPL] = useState<string | null>(null);

  // Port-level acceptance - derived from selectedPO.status + port_code (one PO per port)
  const [togglingPort, setTogglingPort] = useState<string | null>(null);

  // PO action state (reject only - accept is now per-port)
  const [confirmAction, setConfirmAction] = useState<'reject' | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  // Audit log state
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);

  // Manual fulfill state
  const [confirmFulfill, setConfirmFulfill] = useState(false);
  const [fulfilling, setFulfilling] = useState(false);


  // Per-item fulfilled weight inputs (keyed by POItem.id)
  const [fulfillWeightInputs, setFulfillWeightInputs] = useState<Record<number, string>>({});

  // Timeline state
  const [timeline, setTimeline] = useState<{ created_at: string; accepted_at: string | null; fulfilled_at: string | null } | null>(null);

  // Toast + confirmation state
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [confirmSend, setConfirmSend] = useState<string | null>(null);
  const toastTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Collapsible left panel
  const [panelOpen, setPanelOpen] = useState(true);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    if (toastTimeout.current) clearTimeout(toastTimeout.current);
    toastTimeout.current = setTimeout(() => setToast(null), 4000);
  }, []);

  /* ── Fetch PO list ── */
  const fetchPOs = useCallback(async () => {
    setLoadingList(true);
    setSelectedPO(null);
    setCheckedItems(new Set());
    setCoveredItemIds(new Set());
    setBplsByPort(new Map());
    try {
      const ws = formatDate(weekStart);
      const resp = await fetch(`${API_BASE_URL}/vendors/${vendorId}/purchase-orders?week_start=${ws}`);
      const data = await resp.json();
      if (data.success) setPurchaseOrders(data.purchase_orders || []);
    } catch (err) {
      console.error('Error fetching POs:', err);
      setPurchaseOrders([]);
    } finally {
      setLoadingList(false);
    }
  }, [vendorId, weekStart]);

  useEffect(() => { fetchPOs(); }, [fetchPOs]);

  /* ── Refresh PO list only (without resetting selected PO) ── */
  const refreshPOList = useCallback(async () => {
    try {
      const ws = formatDate(weekStart);
      const resp = await fetch(`${API_BASE_URL}/vendors/${vendorId}/purchase-orders?week_start=${ws}`);
      const data = await resp.json();
      if (data.success) setPurchaseOrders(data.purchase_orders || []);
    } catch (err) {
      console.error('Error refreshing PO list:', err);
    }
  }, [vendorId, weekStart]);


  /* ── Fetch PO detail + BPL status + audit log ── */
  const detailRequest = useRef(0);
  const fetchPODetail = async (poId: number) => {
    const requestId = ++detailRequest.current;
    setLoadingDetail(true);
    // Clear the previous PO's BPLs so a failed/slow load can't show them under this PO
    if (selectedPO?.id !== poId) {
      setBplsByPort(new Map());
      setCoveredItemIds(new Set());
    }
    setCheckedItems(new Set());
    setAuditLog([]);
    setTimeline(null);
    try {
      const [poResp, bplResp, auditResp, timelineResp] = await Promise.all([
        fetch(`${API_BASE_URL}/vendors/purchase-orders/${poId}/items`),
        fetch(`${API_BASE_URL}/vendors/purchase-orders/${poId}/bpl`),
        fetch(`${API_BASE_URL}/vendors/purchase-orders/${poId}/audit`),
        fetch(`${API_BASE_URL}/vendors/purchase-orders/${poId}/timeline`),
      ]);
      const poData = await poResp.json();
      const bplData = await bplResp.json();
      const auditData = await auditResp.json();
      const timelineData = await timelineResp.json();
      // A newer PO was clicked while this one loaded - drop these results
      if (requestId !== detailRequest.current) return;

      if (poData.success) {
        setSelectedPO(poData.purchase_order);
        // Initialize fulfilled weight inputs from persisted DB values
        const inputs: Record<number, string> = {};
        for (const item of (poData.purchase_order.items || [])) {
          if (item.fulfilled_weight_kg != null) {
            inputs[item.id] = String(Number(item.fulfilled_weight_kg));
          }
        }
        setFulfillWeightInputs(inputs);
      }
      if (bplData.success) {
        setCoveredItemIds(new Set(bplData.covered_po_item_ids || []));
        const map = new Map<string, ExistingBPL>();
        for (const bpl of (bplData.bpls || [])) {
          map.set(bpl.port_code, bpl);
        }
        setBplsByPort(map);
        // Pre-check: items previously accepted by vendor + items with BPL entries
        const acceptedItemIds = poData.success
          ? (poData.purchase_order.items || []).filter((i: POItem) => i.is_accepted === 'Y').map((i: POItem) => i.id)
          : [];
        const preChecked = new Set<number>([...acceptedItemIds, ...(bplData.covered_po_item_ids || [])]);
        setCheckedItems(preChecked);
      }
      if (auditData.success) {
        setAuditLog(auditData.audit || []);
      }
      if (timelineData.success) {
        setTimeline({
          created_at: timelineData.created_at,
          accepted_at: timelineData.accepted_at,
          fulfilled_at: timelineData.fulfilled_at,
        });
      }
    } catch (err) {
      console.error('Error fetching PO details:', err);
    } finally {
      if (requestId === detailRequest.current) setLoadingDetail(false);
      if (window.innerWidth < 768) setPanelOpen(false);
    }
  };

  /* ── Toggle port accept/reject ── */
  const handleTogglePort = async (portCode: string, action: 'accept' | 'reject') => {
    if (!selectedPO) return;
    setTogglingPort(portCode);
    try {
      const resp = await fetch(
        `${API_BASE_URL}/vendors/purchase-orders/${selectedPO.id}/ports/${encodeURIComponent(portCode)}/${action}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ actor_name: vendorName, actor_code: vendorCode }),
        }
      );
      const data = await resp.json();
      if (resp.ok && data.success) {
        // On reject: clear checkboxes for this port's items
        if (action === 'reject') {
          const portItemIds = selectedPO.items.filter(i => i.port_code === portCode).map(i => i.id);
          setCheckedItems(prev => {
            const next = new Set(prev);
            portItemIds.forEach(id => next.delete(id));
            return next;
          });
        }
        showToast('success', action === 'accept' ? `Port ${portCode} accepted.` : `Port ${portCode} rejected.`);
        await refreshPOList();
        await fetchPODetail(selectedPO.id);
      } else {
        showToast('error', data.detail || `Failed to ${action} port ${portCode}.`);
      }
    } catch (err) {
      console.error(`Error ${action}ing port:`, err);
      showToast('error', 'Network error - could not reach the server.');
    } finally {
      setTogglingPort(null);
    }
  };

  /* ── Reject PO ── */
  const handlePOAction = async (action: 'reject') => {
    if (!selectedPO) return;
    setActionLoading(true);
    try {
      const resp = await fetch(
        `${API_BASE_URL}/vendors/purchase-orders/${selectedPO.id}/${action}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actor_role: 'vendor',
            actor_name: vendorName,
            actor_code: vendorCode,
            notes: actionNote || null,
          }),
        }
      );
      const data = await resp.json();
      if (resp.ok && data.success) {
        showToast('success', 'PO rejected.');
        setConfirmAction(null);
        setActionNote('');
        await refreshPOList();
        await fetchPODetail(selectedPO.id);
      } else {
        showToast('error', data.detail || 'Failed to reject PO.');
      }
    } catch (err) {
      console.error('Error rejecting PO:', err);
      showToast('error', 'Network error - could not reach the server.');
    } finally {
      setActionLoading(false);
    }
  };

  /* ── Manual fulfill ── */
  const handleFulfill = async () => {
    if (!selectedPO) return;
    setConfirmFulfill(false);
    setFulfilling(true);
    const weightKg = [...checkedItems].reduce((sum, id) => {
      const n = parseFloat(fulfillWeightInputs[id] ?? '');
      return sum + (isNaN(n) ? 0 : n);
    }, 0);
    try {
      const resp = await fetch(
        `${API_BASE_URL}/vendors/purchase-orders/${selectedPO.id}/fulfill`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actor_name: vendorName,
            actor_code: vendorCode,
            fulfilled_weight_kg: weightKg > 0 ? weightKg : null,
          }),
        }
      );
      const data = await resp.json();
      if (resp.ok && data.success) {
        showToast('success', 'PO marked as fulfilled.');
        await refreshPOList();
        await fetchPODetail(selectedPO.id);
      } else {
        showToast('error', data.detail || 'Failed to mark as fulfilled.');
      }
    } catch (err) {
      console.error('Error fulfilling PO:', err);
      showToast('error', 'Network error - could not reach the server.');
    } finally {
      setFulfilling(false);
    }
  };

  /* ── Refresh BPL metadata only (no weight overwrite) ── */
  const refreshBPLState = async (poId: number) => {
    try {
      const resp = await fetch(`${API_BASE_URL}/vendors/purchase-orders/${poId}/bpl`);
      const data = await resp.json();
      if (data.success) {
        setCoveredItemIds(new Set(data.covered_po_item_ids || []));
        const map = new Map<string, ExistingBPL>();
        for (const bpl of (data.bpls || [])) map.set(bpl.port_code, bpl);
        setBplsByPort(map);
      }
    } catch (err) {
      console.error('Error refreshing BPL state:', err);
    }
  };

  /* ── Refresh BPL data after Save & Complete (populates weights from boxes) ── */
  const refreshBPL = async () => {
    if (!selectedPO) return;
    try {
      const resp = await fetch(`${API_BASE_URL}/vendors/purchase-orders/${selectedPO.id}/bpl`);
      const data = await resp.json();
      if (data.success) {
        setCoveredItemIds(new Set(data.covered_po_item_ids || []));
        const map = new Map<string, ExistingBPL>();
        for (const bpl of (data.bpls || [])) map.set(bpl.port_code, bpl);
        setBplsByPort(map);
        setCheckedItems(new Set(data.covered_po_item_ids || []));

        // Populate fulfilled weight inputs from BPL box totals (per item) and persist
        const newInputs: Record<number, string> = {};
        for (const bpl of (data.bpls || [])) {
          for (const box of (bpl.boxes || [])) {
            const boxKg = (box.pieces && box.pieces.length > 0)
              ? box.pieces.reduce((s: number, p: { weight_kg: number }) => s + (p.weight_kg || 0), 0)
              : (box.net_weight_kg || 0);
            newInputs[box.po_item_id] = (
              parseFloat(newInputs[box.po_item_id] ?? '0') + boxKg
            ).toFixed(2);
          }
        }
        setFulfillWeightInputs(prev => ({ ...prev, ...newInputs }));
        // Persist each item's weight to DB
        for (const [itemId, kgStr] of Object.entries(newInputs)) {
          const kg = parseFloat(kgStr);
          fetch(`${API_BASE_URL}/vendors/purchase-orders/items/${itemId}/fulfilled-weight`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fulfilled_weight_kg: isNaN(kg) ? null : kg }),
          }).catch(err => console.error('Error saving fulfilled weight from BPL:', err));
        }
      }
    } catch (err) {
      console.error('Error refreshing BPL:', err);
    }
    setBplFormOpen(null);
    await refreshPOList();
  };

  /* ── Send BPL emails ── */
  const handleSendBPL = async (portCode: string) => {
    if (!selectedPO) return;
    setConfirmSend(null); // close confirmation
    setSendingBPL(portCode);
    try {
      // Sum fulfilled weight inputs for selected items only
      const totalFulfilledKg = [...checkedItems].reduce((sum, id) => {
        const n = parseFloat(fulfillWeightInputs[id] ?? '');
        return sum + (isNaN(n) ? 0 : n);
      }, 0);
      const resp = await fetch(
        `${API_BASE_URL}/vendors/purchase-orders/${selectedPO.id}/bpl/${encodeURIComponent(portCode)}/send-email`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fulfilled_weight_kg: totalFulfilledKg > 0 ? totalFulfilledKg : null }),
        },
      );
      const data = await resp.json();
      if (resp.ok && data.success) {
        if (data.warning) showToast('error', data.warning);
        else showToast('success', `BPL emails sent for port ${portCode}!`);
        await refreshBPLState(selectedPO.id);
        // Re-fetch PO detail to pick up any auto-fulfilled status change
        await fetchPODetail(selectedPO.id);
        await refreshPOList();
      } else {
        showToast('error', `Failed to send: ${data.detail || data.message || 'Unknown error'}`);
      }
    } catch (err) {
      console.error('Error sending BPL emails:', err);
      showToast('error', 'Network error - could not reach the server.');
    } finally {
      setSendingBPL(null);
    }
  };

  /* ── Week navigation ── */
  const goToPrevWeek = () => setWeekStart(prev => { const d = new Date(prev); d.setDate(d.getDate() - 7); return d; });
  const goToNextWeek = () => setWeekStart(prev => { const d = new Date(prev); d.setDate(d.getDate() + 7); return d; });
  const goToCurrentWeek = () => setWeekStart(getMonday(new Date()));
  const handleWeekInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = new Date(e.target.value + 'T00:00:00');
    if (!isNaN(picked.getTime())) setWeekStart(getMonday(picked));
  };

  /* ── Checkbox helpers ── */
  const persistItemAccepted = (id: number, accepted: boolean) => {
    fetch(`${API_BASE_URL}/vendors/purchase-orders/items/${id}/accept`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_accepted: accepted }),
    }).catch(err => console.error('Error persisting is_accepted:', err));
  };

  const clearItemFulfilledWeight = (id: number) => {
    setFulfillWeightInputs(prev => { const next = { ...prev }; delete next[id]; return next; });
    fetch(`${API_BASE_URL}/vendors/purchase-orders/items/${id}/fulfilled-weight`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fulfilled_weight_kg: null }),
    }).catch(err => console.error('Error clearing fulfilled weight:', err));
  };

  const toggleItem = (id: number) => {
    const nowAccepted = !checkedItems.has(id);
    setCheckedItems(prev => {
      const next = new Set(prev);
      nowAccepted ? next.add(id) : next.delete(id);
      return next;
    });
    persistItemAccepted(id, nowAccepted);
    if (!nowAccepted) clearItemFulfilledWeight(id);
  };

  const togglePort = (portItems: POItem[]) => {
    const ids = portItems.map(i => i.id);
    const nowAccepted = !ids.every(id => checkedItems.has(id));
    setCheckedItems(prev => {
      const next = new Set(prev);
      ids.forEach(id => nowAccepted ? next.add(id) : next.delete(id));
      return next;
    });
    ids.forEach(id => {
      persistItemAccepted(id, nowAccepted);
      if (!nowAccepted) clearItemFulfilledWeight(id);
    });
  };

  /* ── Status helpers ── */
  const statusBadge = (status: string) => {
    const styles: Record<string, string> = {
      sent:      'bg-blue-100 text-blue-700',
      accepted:  'bg-green-100 text-green-700',
      rejected:  'bg-red-100 text-red-700',
      cancelled: 'bg-gray-100 text-gray-500',
      fulfilled: 'bg-emerald-100 text-emerald-700',
    };
    return styles[status] || 'bg-gray-100 text-gray-700';
  };

  const statusLabel = (status: string) => {
    const labels: Record<string, string> = {
      sent:      'Received',
      accepted:  'Accepted',
      rejected:  'Rejected',
      cancelled: 'Cancelled',
      fulfilled: 'Fulfilled',
    };
    return labels[status] || status;
  };

  /* ── Derived: items grouped by port ── */
  const portGroups = selectedPO ? groupByPort(selectedPO.items) : new Map<string, POItem[]>();

  /* ── Derived: fulfill enabled when ≥1 item checked and all checked items have weight ── */
  // A BPL that exists but was not sent must be sent (which fulfils the PO); manual
  // fulfil is only for POs shipped without a BPL. Otherwise the BPL gets stranded.
  const unsentBplPorts = [...bplsByPort.values()].filter(b => b.status !== 'sent').map(b => b.port_code);
  const canFulfill = unsentBplPorts.length === 0 && checkedItems.size > 0 &&
    [...checkedItems].every(id => parseFloat(fulfillWeightInputs[id] ?? '') > 0);

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6">

      {/* Week Navigation */}
      <div className="flex flex-wrap items-center gap-2 sm:space-x-3 mb-6 bg-white rounded-lg border border-gray-200 px-3 sm:px-4 py-3">
        <button onClick={goToPrevWeek} className="p-1.5 rounded hover:bg-gray-100 transition-colors text-gray-600" title="Previous week">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
        </button>
        <div className="flex items-center space-x-2">
          <span className="text-sm font-semibold text-gray-700">{formatWeekLabel(weekStart)}</span>
          <input type="date" value={formatDate(weekStart)} onChange={handleWeekInput} style={{ minWidth: '130px', boxSizing: 'border-box' }} className="text-xs border border-gray-300 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-blue-400" />
        </div>
        <button onClick={goToNextWeek} className="p-1.5 rounded hover:bg-gray-100 transition-colors text-gray-600" title="Next week">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
        </button>
        <button onClick={goToCurrentWeek} className="px-3 py-1 text-xs font-medium bg-blue-50 text-blue-600 rounded hover:bg-blue-100 transition-colors">This Week</button>
      </div>

      {/* Main Layout */}
      <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start' }}>

        {/* Left Panel - PO List (collapsible) */}
        <div style={{
          width: panelOpen ? '300px' : '0px',
          minWidth: panelOpen ? '300px' : '0px',
          overflow: 'hidden',
          transition: 'all 0.25s ease',
          flexShrink: 0,
        }}>
          <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
            {loadingList && <div className="px-4 py-8 text-center text-gray-400 text-sm">Loading…</div>}
            {!loadingList && purchaseOrders.length === 0 && <div className="px-4 py-8 text-center text-gray-400 text-sm">No purchase orders this week</div>}
            <div className="divide-y divide-gray-100 max-h-[60vh] overflow-y-auto">
              {purchaseOrders.map(po => (
                <div
                  key={po.id}
                  onClick={() => fetchPODetail(po.id)}
                  className={`px-4 py-3 cursor-pointer transition-colors ${
                    selectedPO?.id === po.id ? 'bg-blue-50 border-l-4 border-blue-500' : 'hover:bg-gray-50 border-l-4 border-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-gray-800">{po.po_number}</span>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusBadge(po.status)}`}>{statusLabel(po.status)}</span>
                  </div>
                  <div className="mt-1 text-xs text-gray-500">
                    Estimate #{po.estimate_number} · Port: {po.port_code} · {po.item_count} item{po.item_count !== 1 ? 's' : ''}
                  </div>
                  <div className="mt-0.5 text-xs text-gray-400">{new Date(po.created_at).toLocaleDateString()}</div>
                  {po.fulfilled_weight_kg != null && (
                    <div className="mt-0.5 text-xs font-medium text-emerald-600">
                      ✓ {Number(po.fulfilled_weight_kg).toFixed(2)} kg / {po.fulfilled_weight_lbs != null ? Number(po.fulfilled_weight_lbs).toFixed(2) : (Number(po.fulfilled_weight_kg) * 2.205).toFixed(2)} lbs
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Panel - PO Detail with BPL */}
        <div style={{ flex: 1, minWidth: 0 }}>
          {/* Toggle button row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
            <button
              onClick={() => setPanelOpen(prev => !prev)}
              title={panelOpen ? 'Hide PO list' : 'Show PO list'}
              style={{
                display: 'flex', alignItems: 'center', gap: '6px',
                padding: '6px 12px', backgroundColor: '#f1f5f9', border: '1px solid #e2e8f0',
                borderRadius: '6px', fontSize: '12px', fontWeight: 600, color: '#475569',
                cursor: 'pointer', transition: 'all 0.15s ease',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {panelOpen
                  ? <><path d="M11 17l-5-5 5-5"/><path d="M18 17l-5-5 5-5"/></>
                  : <><path d="M13 7l5 5-5 5"/><path d="M6 7l5 5-5 5"/></>
                }
              </svg>
              {panelOpen ? 'Hide List' : `PO List (${purchaseOrders.length})`}
            </button>
            {!panelOpen && selectedPO && (
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#1e293b' }}>
                {selectedPO.po_number}
              </span>
            )}
          </div>

          {!selectedPO && !loadingDetail && (
            <div className="bg-white rounded-lg border border-gray-200 px-6 py-16 text-center text-gray-400">
              {panelOpen ? 'Select a purchase order to view details' : 'Click "PO List" to select a purchase order'}
            </div>
          )}

          {loadingDetail && (
            <div className="bg-white rounded-lg border border-gray-200 px-6 py-16 text-center text-gray-500">
              Loading PO details…
            </div>
          )}

          {selectedPO && !loadingDetail && (
            <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
              {/* PO Header */}
              <div style={{ padding: '12px 20px', backgroundColor: '#f9fafb', borderBottom: '1px solid #e5e7eb', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                <div>
                  <h3 style={{ color: '#1f2937', fontSize: '17px', fontWeight: 700, margin: 0 }}>{selectedPO.po_number}</h3>
                  <p style={{ color: '#6b7280', fontSize: '12px', marginTop: '2px' }}>
                    Estimate #{selectedPO.estimate_number} · Created {new Date(selectedPO.created_at).toLocaleDateString()}
                  </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  {selectedPO.status === 'sent' && (
                    <button
                      onClick={() => { setActionNote(''); setConfirmAction('reject'); }}
                      style={{ padding: '7px 18px', backgroundColor: '#fff', color: '#dc2626', border: '1px solid #fca5a5', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                    >
                      ✕ Reject PO
                    </button>
                  )}
                  {selectedPO.status === 'accepted' && (
                    <button
                      onClick={() => setConfirmFulfill(true)}
                      disabled={!canFulfill || fulfilling}
                      title={unsentBplPorts.length > 0
                        ? `Send the BPL for port ${unsentBplPorts.join(', ')} instead - sending it marks the PO fulfilled`
                        : !canFulfill ? 'Select items and enter fulfilled weight for each' : 'Mark this PO as fulfilled'}
                      style={{
                        padding: '7px 18px', borderRadius: '6px', fontSize: '13px', fontWeight: 500, border: '1px solid',
                        cursor: (!canFulfill || fulfilling) ? 'not-allowed' : 'pointer',
                        opacity: (!canFulfill || fulfilling) ? 0.5 : 1,
                        backgroundColor: canFulfill ? '#f0fdf4' : '#f9fafb',
                        color: canFulfill ? '#15803d' : '#6b7280',
                        borderColor: canFulfill ? '#86efac' : '#d1d5db',
                      }}
                    >
                      {fulfilling ? 'Marking…' : '✓ Mark as Fulfilled'}
                    </button>
                  )}
                  <span className={`px-3 py-1 rounded-full text-sm font-medium ${statusBadge(selectedPO.status)}`}>
                    {statusLabel(selectedPO.status)}
                  </span>
                </div>
              </div>

              {/* PO Timeline */}
              {timeline && (
                <div style={{ padding: '12px 20px', borderBottom: '1px solid #e5e7eb', backgroundColor: '#fafafa' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0' }}>
                    {/* Created */}
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: '90px' }}>
                      <div style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: '#059669', flexShrink: 0 }} />
                      <div style={{ fontSize: '10px', fontWeight: 700, color: '#059669', marginTop: '4px', textAlign: 'center' }}>Created</div>
                      <div style={{ fontSize: '10px', color: '#6b7280', textAlign: 'center' }}>{new Date(timeline.created_at).toLocaleDateString()}</div>
                    </div>
                    {/* Connector */}
                    <div style={{ flex: 1, height: '2px', backgroundColor: timeline.accepted_at ? '#059669' : '#e5e7eb', marginBottom: '20px' }} />
                    {/* Accepted */}
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: '90px' }}>
                      <div style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: timeline.accepted_at ? '#059669' : '#d1d5db', flexShrink: 0 }} />
                      <div style={{ fontSize: '10px', fontWeight: 700, color: timeline.accepted_at ? '#059669' : '#9ca3af', marginTop: '4px', textAlign: 'center' }}>Accepted</div>
                      <div style={{ fontSize: '10px', color: '#6b7280', textAlign: 'center' }}>{timeline.accepted_at ? new Date(timeline.accepted_at).toLocaleDateString() : '-'}</div>
                    </div>
                    {/* Connector */}
                    <div style={{ flex: 1, height: '2px', backgroundColor: timeline.fulfilled_at ? '#059669' : '#e5e7eb', marginBottom: '20px' }} />
                    {/* Fulfilled */}
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: '90px' }}>
                      <div style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: timeline.fulfilled_at ? '#059669' : '#d1d5db', flexShrink: 0 }} />
                      <div style={{ fontSize: '10px', fontWeight: 700, color: timeline.fulfilled_at ? '#059669' : '#9ca3af', marginTop: '4px', textAlign: 'center' }}>Fulfilled</div>
                      <div style={{ fontSize: '10px', color: '#6b7280', textAlign: 'center' }}>{timeline.fulfilled_at ? new Date(timeline.fulfilled_at).toLocaleDateString() : '-'}</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Instruction bar - context-sensitive */}
              {selectedPO.status === 'sent' && (
                <div style={{ padding: '10px 20px', backgroundColor: '#eff6ff', borderBottom: '1px solid #bfdbfe', fontSize: '12px', color: '#1d4ed8' }}>
                  📋 Review each port below. Click <strong>Accept Port</strong> for ports you can fulfill, or <strong>Reject PO</strong> to decline entirely.
                </div>
              )}
              {selectedPO.status === 'accepted' && (
                <div style={{ padding: '10px 20px', backgroundColor: '#fffbeb', borderBottom: '1px solid #fde68a', fontSize: '12px', color: '#92400e' }}>
                  💡 Select items you can fulfill, then click <strong>Create BPL</strong> per port to fill the box packaging list.
                </div>
              )}
              {(selectedPO.status === 'rejected' || selectedPO.status === 'cancelled') && (
                <div style={{ padding: '10px 20px', backgroundColor: '#fef2f2', borderBottom: '1px solid #fecaca', fontSize: '12px', color: '#dc2626' }}>
                  ⚠️ This purchase order is <strong>{statusLabel(selectedPO.status)}</strong>. No further actions are available.
                </div>
              )}
              {selectedPO.status === 'fulfilled' && unsentBplPorts.length === 0 && (
                <div style={{ padding: '10px 20px', backgroundColor: '#ecfdf5', borderBottom: '1px solid #a7f3d0', fontSize: '12px', color: '#065f46' }}>
                  ✅ This purchase order has been <strong>Fulfilled</strong>. All shipments have been sent.
                </div>
              )}
              {selectedPO.status === 'fulfilled' && unsentBplPorts.length > 0 && (
                <div style={{ padding: '10px 20px', backgroundColor: '#fffbeb', borderBottom: '1px solid #fde68a', fontSize: '12px', color: '#92400e' }}>
                  ⚠️ This PO is marked <strong>Fulfilled</strong>, but the BPL for port {unsentBplPorts.join(', ')} has not been sent yet. Click <strong>Send BPL</strong> below.
                </div>
              )}

              {/* PO Items - grouped by port */}
              <div style={{ padding: '16px' }}>
                {Array.from(portGroups.entries()).map(([port, items]) => {
                  const portBPL = bplsByPort.get(port);
                  const allPortIds = items.map(i => i.id);
                  const allChecked = allPortIds.every(id => checkedItems.has(id));
                  const someChecked = allPortIds.some(id => checkedItems.has(id));
                  const checkedPortItems = items.filter(i => checkedItems.has(i.id));
                  const hasCheckedItems = checkedPortItems.length > 0;
                  const isPortAccepted = selectedPO.status === 'accepted' || selectedPO.status === 'fulfilled';
                  const isPortRejected = selectedPO.status === 'rejected';
                  const canCreateBPL = isPortAccepted;
                  const isToggling = togglingPort === port;
                  const bplSent = portBPL?.status === 'sent';
                  const poFulfilled = selectedPO.status === 'fulfilled';
                  const toggleLocked = bplSent || poFulfilled;

                  return (
                    <div key={port} style={{ marginBottom: '20px', border: '1px solid #d1d5db', borderRadius: '8px', overflow: 'hidden' }}>
                      {/* Port header row */}
                      <div style={S.portHeader}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <input
                            type="checkbox"
                            checked={allChecked}
                            ref={(el) => { if (el) el.indeterminate = someChecked && !allChecked; }}
                            onChange={() => !poFulfilled && togglePort(items)}
                            disabled={poFulfilled}
                            style={{ ...S.checkbox, opacity: poFulfilled ? 0.4 : 1 }}
                          />
                          <span style={{ fontSize: '14px', fontWeight: 700, color: '#0A3D5C' }}>
                            Port: {port}
                          </span>
                          <span style={{ fontSize: '12px', color: '#6b7280' }}>
                            ({items.length} item{items.length !== 1 ? 's' : ''})
                          </span>
                          {portBPL && (
                            <span style={S.bplBadge(portBPL.status)}>
                              <span style={S.statusDot(portBPL.status)} />
                              BPL {portBPL.status === 'sent' ? 'Sent' : portBPL.status === 'completed' ? 'Completed' : 'Draft'}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                          {/* Port accept/reject toggle - hidden after BPL sent or PO fulfilled */}
                          {!bplSent && !poFulfilled && <div
                            onClick={() => !isToggling && !toggleLocked && handleTogglePort(port, isPortAccepted ? 'reject' : 'accept')}
                            style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: toggleLocked ? 'not-allowed' : isToggling ? 'wait' : 'pointer', opacity: isToggling ? 0.6 : 1, userSelect: 'none' }}
                            title={toggleLocked ? 'Cannot change - BPL already sent' : isPortAccepted ? 'Click to reject this port' : 'Click to accept this port'}
                          >
                            {/* Track */}
                            <div
                              className="port-toggle-track"
                              style={{
                                width: '40px', height: '22px', borderRadius: '11px', position: 'relative', flexShrink: 0,
                                backgroundColor: isPortAccepted ? '#059669' : isPortRejected ? '#ef4444' : '#d1d5db',
                              }}
                            >
                              {/* Thumb */}
                              <div
                                className="port-toggle-thumb"
                                style={{
                                  position: 'absolute', top: '3px', width: '16px', height: '16px',
                                  borderRadius: '50%', backgroundColor: '#fff',
                                  boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
                                  transform: isPortAccepted ? 'translateX(21px)' : 'translateX(3px)',
                                }}
                              />
                            </div>
                            {/* Label */}
                            <span style={{
                              fontSize: '11px', fontWeight: 600, minWidth: '52px',
                              color: isPortAccepted ? '#059669' : isPortRejected ? '#ef4444' : '#9ca3af',
                            }}>
                              {isPortAccepted ? 'Accepted' : isPortRejected ? 'Rejected' : 'Pending'}
                            </span>
                          </div>}
                          {(selectedPO.status === 'rejected' || selectedPO.status === 'cancelled') && (
                            <span style={{ fontSize: '12px', color: '#9ca3af', fontStyle: 'italic' }}>PO not active</span>
                          )}
                          {/* Edit: BPL exists and can still change */}
                          {canCreateBPL && portBPL && !bplSent && !poFulfilled && (
                            <button
                              style={S.bplBtnEdit}
                              onClick={() => {
                                const existingPoItemIds = new Set(portBPL.boxes.map(b => b.po_item_id));
                                const editItems = items.filter(i => existingPoItemIds.has(i.id) || checkedItems.has(i.id));
                                setBplFormOpen({ portCode: port, items: editItems, existing: portBPL });
                              }}
                            >
                              ✏️ Edit BPL
                            </button>
                          )}
                          {/* Send: any completed BPL on an accepted OR fulfilled PO (a PO marked
                              fulfilled before sending must still be able to send its BPL) */}
                          {canCreateBPL && portBPL?.status === 'completed' && (
                            <button
                              style={sendingBPL === port ? S.bplBtnSending : S.bplBtnSend}
                              disabled={sendingBPL === port}
                              onClick={() => setConfirmSend(port)}
                            >
                              {sendingBPL === port ? (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                  <span style={{ display: 'inline-block', width: '12px', height: '12px', border: '2px solid #d1d5db', borderTopColor: '#059669', borderRadius: '50%', animation: 'poSpin 0.6s linear infinite' }} />
                                  Sending…
                                </span>
                              ) : '📧 Send BPL'}
                            </button>
                          )}
                          {/* Draft: show why Send is not available yet */}
                          {canCreateBPL && portBPL?.status === 'draft' && !poFulfilled && (
                            <button style={S.bplBtnDisabled} disabled
                              title="This BPL is a draft. Open Edit BPL and click Save & Complete, then you can send it.">
                              📧 Send BPL
                            </button>
                          )}
                          {/* Create: no BPL yet */}
                          {!portBPL && !poFulfilled && (
                            <button
                              style={canCreateBPL && hasCheckedItems ? S.bplBtnActive : S.bplBtnDisabled}
                              disabled={!canCreateBPL || !hasCheckedItems}
                              onClick={() => canCreateBPL && setBplFormOpen({ portCode: port, items: checkedPortItems, existing: null })}
                              title={!canCreateBPL ? 'Accept this port to create a BPL' : hasCheckedItems ? `Create BPL for ${checkedPortItems.length} selected items` : 'Select items first'}
                            >
                              📦 Create BPL
                            </button>
                          )}
                        </div>
                      </div>

                      {canCreateBPL && portBPL?.status === 'draft' && !poFulfilled && (
                        <div style={{ padding: '6px 14px', fontSize: '12px', color: '#92400e', backgroundColor: '#fffbeb', borderBottom: '1px solid #fde68a' }}>
                          BPL saved as draft. Click <strong>Edit BPL</strong> and then <strong>Save &amp; Complete</strong> to enable <strong>Send BPL</strong>.
                        </div>
                      )}

                      {/* Items table */}
                      <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: '700px' }}>
                        <thead style={{ backgroundColor: '#0A3D5C' }}>
                          <tr>
                            <th style={{ ...S.th('left'), width: '36px' }}></th>
                            <th style={S.th('left')}>Fish</th>
                            <th style={S.th('left')}>Cut</th>
                            <th style={S.th('left')}>Grade</th>
                            <th style={S.th('right')}>Size</th>
                            <th style={S.th('right')}>Price/kg</th>
                            <th style={S.th('right')}>Freight/kg</th>
                            <th style={S.th('right')}>Total/kg</th>
                            <th style={S.th('right')}>Wt (kg)</th>
                            <th style={S.th('right')}>Fulfilled Wt (kg)</th>
                            <th style={{ ...S.th('left'), width: '50px', textAlign: 'center' }}>BPL</th>
                          </tr>
                        </thead>
                        <tbody>
                          {items.map((item, idx) => {
                            const isCovered = coveredItemIds.has(item.id);
                            const isChecked = checkedItems.has(item.id);
                            const rowBg = isCovered
                              ? (idx % 2 === 0 ? '#ecfdf5' : '#d1fae5')
                              : (idx % 2 === 0 ? '#ffffff' : '#f9fafb');
                            return (
                              <tr key={item.id} style={{ backgroundColor: rowBg }}>
                                <td style={{ ...S.td('left'), textAlign: 'center' }}>
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => !poFulfilled && toggleItem(item.id)}
                                    disabled={poFulfilled}
                                    style={{ ...S.checkbox, opacity: poFulfilled ? 0.4 : 1 }}
                                  />
                                </td>
                                <td style={S.td('left')}>{item.fish_name}</td>
                                <td style={S.td('left')}>{item.cut_name}</td>
                                <td style={S.td('left')}>{item.grade_name}</td>
                                <td style={S.td('right')}>{item.fish_size || '-'}</td>
                                <td style={{ ...S.td('right'), fontWeight: 500 }}>${Number(item.price_per_kg).toFixed(2)}</td>
                                <td style={S.td('right')}>${Number(item.airfreight_per_kg).toFixed(2)}</td>
                                <td style={{ ...S.td('right'), fontWeight: 600 }}>${Number(item.total_per_kg).toFixed(2)}</td>
                                <td style={{ ...S.td('right'), color: '#065f46', fontWeight: 600 }}>{Number(item.order_weight_kg).toLocaleString()}</td>
                                {(() => {
                                  const inputVal = fulfillWeightInputs[item.id] ?? '';
                                  const parsedKg = parseFloat(inputVal);
                                  return (
                                    <td style={{ ...S.td('right'), padding: '4px 6px' }}>
                                      {bplSent || selectedPO.fulfilled_weight_kg != null ? (
                                        <span style={{ color: parsedKg > 0 ? '#059669' : '#9ca3af', fontWeight: parsedKg > 0 ? 600 : 400 }}>
                                          {parsedKg > 0 ? parsedKg.toFixed(2) : '-'}
                                        </span>
                                      ) : (
                                        <input
                                          type="number"
                                          min="0"
                                          step="0.01"
                                          value={inputVal}
                                          disabled={!isChecked}
                                          onChange={e => setFulfillWeightInputs(prev => ({ ...prev, [item.id]: e.target.value }))}
                                          onBlur={e => {
                                            const kg = parseFloat(e.target.value);
                                            fetch(`${API_BASE_URL}/vendors/purchase-orders/items/${item.id}/fulfilled-weight`, {
                                              method: 'PATCH',
                                              headers: { 'Content-Type': 'application/json' },
                                              body: JSON.stringify({ fulfilled_weight_kg: isNaN(kg) ? null : kg }),
                                            }).catch(err => console.error('Error saving fulfilled weight:', err));
                                          }}
                                          placeholder="kg"
                                          style={{
                                            width: '80px', padding: '4px 6px', border: '1px solid #d1d5db',
                                            borderRadius: '4px', fontSize: '12px', textAlign: 'right',
                                            outline: 'none', color: '#059669', fontWeight: 600,
                                            opacity: isChecked ? 1 : 0.35, cursor: isChecked ? 'auto' : 'not-allowed',
                                          }}
                                        />
                                      )}
                                    </td>
                                  );
                                })()}
                                <td style={{ ...S.td('left'), textAlign: 'center' }}>
                                  {isCovered && (
                                    <span title="BPL exists for this item" style={{ color: '#059669', fontSize: '16px', fontWeight: 700 }}>✓</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      </div>
                    </div>
                  );
                })}

                {/* Grand totals */}
                {selectedPO.items.length > 0 && (() => {
                  const totalFulfilledKg = selectedPO.items.reduce((s, i) => {
                    if (!checkedItems.has(i.id)) return s;
                    const n = parseFloat(fulfillWeightInputs[i.id] ?? '');
                    return s + (isNaN(n) ? 0 : n);
                  }, 0);
                  return (
                    <div style={{ marginTop: '12px', display: 'flex', justifyContent: 'flex-end', gap: '24px', fontSize: '13px', fontWeight: 700 }}>
                      <span style={{ color: '#6b7280' }}>Fulfilled Total:</span>
                      <span style={{ color: totalFulfilledKg > 0 ? '#059669' : '#9ca3af' }}>
                        {totalFulfilledKg > 0 ? totalFulfilledKg.toFixed(2) : '-'} kg
                      </span>
                    </div>
                  );
                })()}

                {/* Audit Log */}
                {auditLog.length > 0 && (
                  <div style={{ marginTop: '24px', borderTop: '1px solid #e5e7eb', paddingTop: '16px' }}>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#374151', marginBottom: '10px' }}>Activity</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {auditLog.map(entry => (
                        <div key={entry.id} style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', fontSize: '12px' }}>
                          <div style={{ width: '130px', flexShrink: 0, color: '#9ca3af' }}>
                            {new Date(entry.created_at).toLocaleString()}
                          </div>
                          <div style={{ color: '#6b7280', width: '60px', flexShrink: 0, textTransform: 'capitalize' }}>
                            {entry.actor_role}
                          </div>
                          <div style={{ flex: 1, color: '#1f2937' }}>
                            <span style={{ fontWeight: 600 }}>{entry.actor_name || entry.actor_code}</span>
                            {' - '}
                            <span style={{ color: '#6b7280' }}>
                              {entry.from_status ? `${statusLabel(entry.from_status)} → ` : ''}{statusLabel(entry.to_status)}
                            </span>
                            {entry.notes && (
                              <span style={{ color: '#92400e', marginLeft: '8px', fontStyle: 'italic' }}>"{entry.notes}"</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* BPL Form Modal */}
      {bplFormOpen && selectedPO && (
        <BPLForm
          poId={selectedPO.id}
          portCode={bplFormOpen.portCode}
          selectedItems={bplFormOpen.items}
          existingBPL={bplFormOpen.existing}
          onClose={() => setBplFormOpen(null)}
          onSaved={refreshBPL}
        />
      )}

      {/* ── Inline Toast ── */}
      {toast && (
        <div style={{
          position: 'fixed', top: '20px', right: '20px', zIndex: 100,
          padding: '14px 20px', borderRadius: '10px', fontSize: '14px', fontWeight: 600,
          boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
          display: 'flex', alignItems: 'center', gap: '10px',
          animation: 'poToastIn 0.3s ease-out',
          backgroundColor: toast.type === 'success' ? '#ecfdf5' : '#fef2f2',
          color: toast.type === 'success' ? '#065f46' : '#dc2626',
          border: `1px solid ${toast.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
        }}>
          <span style={{ fontSize: '18px' }}>{toast.type === 'success' ? '✅' : '❌'}</span>
          {toast.message}
          <button
            onClick={() => setToast(null)}
            style={{ marginLeft: '8px', background: 'none', border: 'none', fontSize: '18px', cursor: 'pointer', color: 'inherit', lineHeight: 1 }}
          >×</button>
        </div>
      )}

      {/* ── Reject Confirmation Dialog ── */}
      {confirmAction && selectedPO && (
        <div style={{
          position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60,
        }} onClick={() => setConfirmAction(null)}>
          <div style={{
            backgroundColor: '#fff', borderRadius: '12px', padding: '28px 32px',
            maxWidth: '420px', width: '90%', boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            animation: 'poToastIn 0.2s ease-out',
          }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b', marginBottom: '8px' }}>
              ✕ Reject Purchase Order?
            </div>
            <p style={{ fontSize: '13px', color: '#6b7280', lineHeight: 1.5, margin: '0 0 16px' }}>
              You are rejecting {selectedPO.po_number}. Please provide a reason (optional).
            </p>
            <textarea
              value={actionNote}
              onChange={e => setActionNote(e.target.value)}
              placeholder="Reason for rejection (optional)…"
              rows={3}
              style={{
                width: '100%', padding: '8px 10px', border: '1px solid #d1d5db', borderRadius: '6px',
                fontSize: '13px', resize: 'vertical', outline: 'none', marginBottom: '16px',
                boxSizing: 'border-box',
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                onClick={() => setConfirmAction(null)}
                disabled={actionLoading}
                style={{ padding: '8px 20px', backgroundColor: '#fff', color: '#374151', border: '1px solid #d1d5db', borderRadius: '6px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}
              >Cancel</button>
              <button
                onClick={() => handlePOAction('reject')}
                disabled={actionLoading}
                style={{
                  padding: '8px 20px', border: 'none', borderRadius: '6px', fontSize: '13px', fontWeight: 600,
                  cursor: actionLoading ? 'wait' : 'pointer', backgroundColor: '#dc2626',
                  color: '#fff', opacity: actionLoading ? 0.7 : 1,
                }}
              >
                {actionLoading ? 'Processing…' : 'Reject'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Fulfill Confirmation Dialog ── */}
      {confirmFulfill && selectedPO && (
        <div style={{
          position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60,
        }} onClick={() => setConfirmFulfill(false)}>
          <div style={{
            backgroundColor: '#fff', borderRadius: '12px', padding: '28px 32px',
            maxWidth: '380px', width: '90%', boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            animation: 'poToastIn 0.2s ease-out',
          }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b', marginBottom: '10px' }}>
              ✓ Mark PO as Fulfilled?
            </div>
            <p style={{ fontSize: '13px', color: '#6b7280', lineHeight: 1.5, margin: '0 0 20px' }}>
              This will mark <strong>{selectedPO.po_number}</strong> as fulfilled.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                onClick={() => setConfirmFulfill(false)}
                style={{ padding: '8px 20px', backgroundColor: '#fff', color: '#374151', border: '1px solid #d1d5db', borderRadius: '6px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}
              >Cancel</button>
              <button
                onClick={handleFulfill}
                style={{ padding: '8px 20px', backgroundColor: '#059669', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
              >✓ Confirm Fulfill</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Send Confirmation Dialog ── */}
      {confirmSend && (
        <div style={{
          position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.4)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60,
        }} onClick={() => setConfirmSend(null)}>
          <div style={{
            backgroundColor: '#fff', borderRadius: '12px', padding: '28px 32px',
            maxWidth: '400px', width: '90%', boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            animation: 'poToastIn 0.2s ease-out',
          }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: '16px', fontWeight: 700, color: '#1e293b', marginBottom: '8px' }}>
              📧 Send BPL Emails?
            </div>
            <p style={{ fontSize: '13px', color: '#6b7280', lineHeight: 1.5, margin: '0 0 20px' }}>
              This will email the Box Packaging List for port <strong>{confirmSend}</strong> to both the owner and vendor.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                onClick={() => setConfirmSend(null)}
                style={{ padding: '8px 20px', backgroundColor: '#fff', color: '#374151', border: '1px solid #d1d5db', borderRadius: '6px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}
              >Cancel</button>
              <button
                onClick={() => handleSendBPL(confirmSend)}
                style={{ padding: '8px 20px', backgroundColor: '#059669', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
              >Yes, Send</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VendorPOTab;
