import React, { useEffect, useMemo, useState } from 'react';
import { Toast, useToast } from './Toast';
import PhoneInput, { formatPhone, phoneError } from './PhoneInput';

// ─── Types (GET /buyer-pricing/companies) ────────────────────────────────────

interface Port { id: number; code: string; name: string; }

interface CompanyUser {
  id: number;
  company_id: number;
  name: string;
  email: string | null;
  phone: string | null;
  role: string | null;
  active: boolean;
  is_email_enabled: boolean;
}

interface Company {
  id: number;
  name: string;
  address: string | null;
  phone: string | null;
  active: boolean;
  ports: Port[];
  users: CompanyUser[];
}

interface CompanyForm { name: string; phone: string; address: string; port_ids: number[]; }
interface UserForm { name: string; email: string; phone: string; role: string; is_email_enabled: boolean; }

const emptyCompany: CompanyForm = { name: '', phone: '', address: '', port_ids: [] };
const emptyUser: UserForm = { name: '', email: '', phone: '', role: '', is_email_enabled: true };
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const inp = "w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400";
const inpSm = "w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400";
const lbl = "block text-xs font-medium text-gray-600 mb-1";
const btnP = "px-4 py-2 bg-blue-600 text-white rounded-md text-sm font-medium hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed";
const btnS = "px-4 py-2 bg-gray-100 text-gray-700 rounded-md text-sm border border-gray-300 hover:bg-gray-200";
const editBtn = "px-2 py-1 text-xs text-blue-600 border border-blue-200 rounded hover:bg-blue-50";
const delBtn = "px-2 py-1 text-xs text-red-600 border border-red-200 rounded hover:bg-red-50";
const okBtn = "px-2 py-1 text-xs text-green-700 border border-green-200 rounded hover:bg-green-50";

const CompaniesSection: React.FC<{ apiBaseUrl: string }> = ({ apiBaseUrl }) => {
  const base = `${apiBaseUrl}/buyer-pricing/companies`;
  const [companies, setCompanies] = useState<Company[]>([]);
  const [ports, setPorts] = useState<Port[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  // Company add/edit form (editId null = adding)
  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [form, setForm] = useState<CompanyForm>(emptyCompany);

  // User add/edit: keyed by company; userEditId null = adding
  const [userFormFor, setUserFormFor] = useState<number | null>(null);
  const [userEditId, setUserEditId] = useState<number | null>(null);
  const [userForm, setUserForm] = useState<UserForm>(emptyUser);

  const [saving, setSaving] = useState(false);
  const { toast, showToast, clear } = useToast();

  useEffect(() => {
    Promise.all([
      fetch(base).then(r => r.json()),
      fetch(`${apiBaseUrl}/dictionary/DESTINATION`).then(r => r.ok ? r.json() : []),
    ])
      .then(([c, p]) => { setCompanies(c.companies ?? []); setPorts(p ?? []); })
      .catch(() => showToast({ type: 'error', text: 'Could not load companies' }))
      .finally(() => setLoading(false));
  }, [base, apiBaseUrl, showToast]);

  /** Call the API; on success refresh the list from the response and show a toast. */
  const call = async (method: string, url: string, body: object | undefined, success: string): Promise<any | null> => {
    setSaving(true);
    try {
      const r = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const d = await r.json();
      if (!r.ok) {
        const detail = Array.isArray(d.detail) ? d.detail.map((e: any) => e.msg.replace(/^Value error, /, '')).join('; ') : d.detail;
        throw new Error(detail || 'Request failed');
      }
      setCompanies(d.companies);
      showToast({ type: 'success', text: success });
      return d;
    } catch (e: any) {
      showToast({ type: 'error', text: e.message });
      return null;
    } finally {
      setSaving(false);
    }
  };

  // ─── Company actions ───────────────────────────────────────────────────────

  const openAdd = () => { setEditId(null); setForm(emptyCompany); setFormOpen(true); };
  const openEdit = (c: Company) => {
    setEditId(c.id);
    setForm({ name: c.name, phone: formatPhone(c.phone), address: c.address ?? '', port_ids: c.ports.map(p => p.id) });
    setFormOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const closeForm = () => { setFormOpen(false); setEditId(null); setForm(emptyCompany); };

  const saveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phoneError(form.phone)) return;
    const existing = companies.find(c => c.id === editId);
    const body = { ...form, active: existing ? existing.active : true };
    const d = editId
      ? await call('PUT', `${base}/${editId}`, body, `${form.name} updated`)
      : await call('POST', base, body, `${form.name} added. Now add its users.`);
    if (d) {
      closeForm();
      // A new company opens with its user form ready
      if (!editId && d.company_id) {
        setExpanded(prev => new Set(prev).add(d.company_id));
        openAddUser(d.company_id);
      }
    }
  };

  const setCompanyActive = async (c: Company, active: boolean) => {
    if (!active && !window.confirm(`Deactivate ${c.name}? It will no longer appear in pricing. Its estimates and POs are kept.`)) return;
    if (active) {
      await call('PUT', `${base}/${c.id}`, {
        name: c.name, phone: c.phone, address: c.address, port_ids: c.ports.map(p => p.id), active: true,
      }, `${c.name} reactivated`);
    } else {
      await call('DELETE', `${base}/${c.id}`, undefined, `${c.name} deactivated`);
    }
  };

  // ─── User actions ──────────────────────────────────────────────────────────

  const openAddUser = (companyId: number) => { setUserFormFor(companyId); setUserEditId(null); setUserForm(emptyUser); };
  const openEditUser = (u: CompanyUser) => {
    setUserFormFor(u.company_id);
    setUserEditId(u.id);
    setUserForm({ name: u.name, email: u.email ?? '', phone: formatPhone(u.phone), role: u.role ?? '', is_email_enabled: u.is_email_enabled });
  };
  const closeUserForm = () => { setUserFormFor(null); setUserEditId(null); setUserForm(emptyUser); };

  const userEmailError = userForm.email.trim() && !EMAIL_RE.test(userForm.email.trim()) ? 'Enter a valid email' : null;

  const saveUser = async (e: React.FormEvent, companyId: number) => {
    e.preventDefault();
    if (userEmailError || phoneError(userForm.phone)) return;
    const existing = companies.find(c => c.id === companyId)?.users.find(u => u.id === userEditId);
    const body = { ...userForm, active: existing ? existing.active : true };
    const d = userEditId
      ? await call('PUT', `${base}/${companyId}/users/${userEditId}`, body, `${userForm.name} updated`)
      : await call('POST', `${base}/${companyId}/users`, body, `${userForm.name} added`);
    if (d) closeUserForm();
  };

  const setUserActive = async (u: CompanyUser, active: boolean) => {
    if (!active && !window.confirm(`Deactivate ${u.name}? They will stop appearing in pricing and estimate emails.`)) return;
    if (active) {
      await call('PUT', `${base}/${u.company_id}/users/${u.id}`, {
        name: u.name, email: u.email, phone: u.phone, role: u.role, is_email_enabled: u.is_email_enabled, active: true,
      }, `${u.name} reactivated`);
    } else {
      await call('DELETE', `${base}/${u.company_id}/users/${u.id}`, undefined, `${u.name} deactivated`);
    }
  };

  const toggleEmail = (u: CompanyUser) => call('PUT', `${base}/${u.company_id}/users/${u.id}`, {
    name: u.name, email: u.email, phone: u.phone, role: u.role, active: u.active, is_email_enabled: !u.is_email_enabled,
  }, `${u.name}: estimate emails ${u.is_email_enabled ? 'off' : 'on'}`);

  // ─── Filtering ─────────────────────────────────────────────────────────────

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return companies
      .filter(c => showInactive || c.active)
      .filter(c => !q || c.name.toLowerCase().includes(q)
        || c.users.some(u => [u.name, u.email].some(v => v?.toLowerCase().includes(q))
          || (qDigits.length >= 3 && [u.phone, c.phone].some(v => (v ?? '').replace(/\D/g, '').includes(qDigits)))));
  }, [companies, search, showInactive]);

  const inactiveCount = companies.filter(c => !c.active).length;

  const toggleExpanded = (id: number) => setExpanded(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // ─── Render ────────────────────────────────────────────────────────────────

  const userFormRow = (companyId: number) => (
    <tr className="bg-blue-50/60">
      <td colSpan={6} className="px-3 py-3">
        <form onSubmit={e => saveUser(e, companyId)} className="grid grid-cols-1 md:grid-cols-8 gap-2 items-end">
          <div className="md:col-span-1"><label className={lbl}>Name *</label>
            <input className={inpSm} required autoFocus value={userForm.name} placeholder="Full name"
              onChange={e => setUserForm(f => ({ ...f, name: e.target.value }))} /></div>
          <div className="md:col-span-2"><label className={lbl}>Email</label>
            <input className={`${inpSm} ${userEmailError ? 'border-red-400 bg-red-50' : ''}`} type="email" value={userForm.email}
              placeholder="name@company.com" onChange={e => setUserForm(f => ({ ...f, email: e.target.value }))} />
            {userEmailError && <p className="text-[11px] text-red-600 mt-0.5">{userEmailError}</p>}</div>
          <div className="md:col-span-2"><label className={lbl}>Phone</label>
            <PhoneInput value={userForm.phone} inputClass={inpSm}
              onChange={v => setUserForm(f => ({ ...f, phone: v }))} /></div>
          <div><label className={lbl}>Role</label>
            <input className={inpSm} value={userForm.role} placeholder="e.g. Buyer"
              onChange={e => setUserForm(f => ({ ...f, role: e.target.value }))} /></div>
          <div className="md:col-span-2 flex gap-2 justify-end">
            <button type="button" className={btnS} onClick={closeUserForm}>Cancel</button>
            <button type="submit" className={btnP} disabled={saving || !!userEmailError || !!phoneError(userForm.phone)}>
              {saving ? 'Saving...' : userEditId ? 'Update' : 'Add'}
            </button>
          </div>
          <label className="md:col-span-8 inline-flex items-center gap-2 text-xs text-gray-600">
            <input type="checkbox" checked={userForm.is_email_enabled}
              onChange={e => setUserForm(f => ({ ...f, is_email_enabled: e.target.checked }))} />
            Send estimate emails to this user
          </label>
        </form>
      </td>
    </tr>
  );

  return (
    <div className="space-y-4">
      <Toast toast={toast} onClose={clear} />

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <input className={`${inp} max-w-xs`} placeholder="Search company, user, email or phone"
          value={search} onChange={e => setSearch(e.target.value)} />
        {inactiveCount > 0 && (
          <label className="inline-flex items-center gap-2 text-sm text-gray-600">
            <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} />
            Show inactive ({inactiveCount})
          </label>
        )}
        {!formOpen && <button className={`${btnP} ml-auto`} onClick={openAdd}>+ Add Company</button>}
      </div>

      {/* Company form */}
      {formOpen && (
        <div className="border border-gray-200 rounded-lg p-4">
          <h3 className="font-semibold text-gray-800 mb-4">{editId ? 'Edit Company' : 'Add Company'}</h3>
          <form onSubmit={saveCompany} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div><label className={lbl}>Company Name *</label>
              <input className={inp} required autoFocus value={form.name} placeholder="e.g. Blue Ocean Seafood Inc."
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
            <div><label className={lbl}>Phone</label>
              <PhoneInput value={form.phone} inputClass={inp}
                onChange={v => setForm(f => ({ ...f, phone: v }))} /></div>
            <div className="md:col-span-2"><label className={lbl}>Address</label>
              <textarea className={inp} rows={2} value={form.address} placeholder="Street, City, State ZIP"
                onChange={e => setForm(f => ({ ...f, address: e.target.value }))} /></div>
            <div className="md:col-span-2">
              <label className={lbl}>Ports <span className="font-normal text-gray-400">(the company's buyers see vendor quotes for these ports)</span></label>
              <div className="flex flex-wrap gap-2">
                {ports.map(p => {
                  const on = form.port_ids.includes(p.id);
                  return (
                    <button type="button" key={p.id}
                      onClick={() => setForm(f => ({ ...f, port_ids: on ? f.port_ids.filter(x => x !== p.id) : [...f.port_ids, p.id] }))}
                      className={`px-3 py-1.5 rounded-full text-sm border ${on ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}
                      title={p.name}>
                      {on ? '✓ ' : ''}{p.code}
                    </button>
                  );
                })}
                {ports.length === 0 && <span className="text-xs text-gray-400">No ports set up. Add them under Destinations.</span>}
              </div>
              {form.port_ids.length === 0 && ports.length > 0 && (
                <p className="text-[11px] text-amber-700 mt-1">Without ports, this company's buyers will not see any vendor quotes in pricing.</p>
              )}
            </div>
            <div className="md:col-span-2 flex justify-end gap-2">
              <button type="button" className={btnS} onClick={closeForm}>Cancel</button>
              <button type="submit" className={btnP} disabled={saving || !!phoneError(form.phone)}>{saving ? 'Saving...' : editId ? 'Update' : 'Add Company'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Company list */}
      {loading && <div className="text-center text-gray-400 py-10 text-sm">Loading companies...</div>}
      {!loading && visible.length === 0 && (
        <div className="text-center text-gray-400 py-10 text-sm">
          {search ? `No companies match "${search}".` : 'No companies yet. Click "+ Add Company" to create one.'}
        </div>
      )}

      {visible.map(c => {
        const open = expanded.has(c.id);
        const users = c.users.filter(u => showInactive || u.active);
        const activeUsers = c.users.filter(u => u.active).length;
        return (
          <div key={c.id} className={`border rounded-lg overflow-hidden ${c.active ? 'border-gray-200' : 'border-gray-200 opacity-70'}`}>
            {/* Company header */}
            <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 ${editId === c.id ? 'bg-blue-50' : 'bg-gray-50'}`}>
              <button onClick={() => toggleExpanded(c.id)} className="flex items-center gap-2 text-left" aria-expanded={open}>
                <span className="text-gray-400 text-xs w-3">{open ? '▼' : '▶'}</span>
                <span className="font-semibold text-gray-800">{c.name}</span>
              </button>
              {!c.active && <span className="px-2 py-0.5 rounded text-xs font-medium bg-gray-200 text-gray-600">Inactive</span>}
              {c.phone && <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} className="text-sm text-gray-600 hover:underline">{formatPhone(c.phone)}</a>}
              <span className="flex gap-1">
                {c.ports.map(p => <span key={p.id} className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700">{p.code}</span>)}
                {c.ports.length === 0 && <span className="text-[11px] text-amber-700">No ports</span>}
              </span>
              <span className="text-xs text-gray-500">{activeUsers} user{activeUsers === 1 ? '' : 's'}</span>
              <span className="ml-auto flex gap-1">
                <button className={editBtn} onClick={() => openEdit(c)}>Edit</button>
                {c.active
                  ? <button className={delBtn} onClick={() => setCompanyActive(c, false)}>Deactivate</button>
                  : <button className={okBtn} onClick={() => setCompanyActive(c, true)}>Reactivate</button>}
              </span>
            </div>

            {/* Users */}
            {open && (
              <div className="overflow-x-auto">
                {c.address && <div className="px-4 py-2 text-xs text-gray-500 border-t border-gray-100 whitespace-pre-line">{c.address}</div>}
                <table className="w-full text-sm">
                  <thead><tr>
                    {['Name', 'Email', 'Phone', 'Role', 'Estimate emails', ''].map(h => (
                      <th key={h} className="px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase border-y border-gray-200">{h}</th>
                    ))}
                  </tr></thead>
                  <tbody>
                    {users.map(u => userFormFor === c.id && userEditId === u.id ? (
                      <React.Fragment key={u.id}>{userFormRow(c.id)}</React.Fragment>
                    ) : (
                      <tr key={u.id} className={`border-t border-gray-100 hover:bg-gray-50 ${u.active ? '' : 'text-gray-400'}`}>
                        <td className="px-3 py-2 font-medium">{u.name}{!u.active && <span className="ml-2 text-[11px] font-normal">(inactive)</span>}</td>
                        <td className="px-3 py-2">{u.email ? <a className="text-blue-600 hover:underline" href={`mailto:${u.email}`}>{u.email}</a> : <span className="text-gray-300">-</span>}</td>
                        <td className="px-3 py-2">{u.phone ? <a className="hover:underline whitespace-nowrap" href={`tel:${u.phone.replace(/[^\d+]/g, '')}`}>{formatPhone(u.phone)}</a> : <span className="text-gray-300">-</span>}</td>
                        <td className="px-3 py-2 text-gray-600">{u.role || <span className="text-gray-300">-</span>}</td>
                        <td className="px-3 py-2">
                          <button type="button" role="switch" aria-checked={u.is_email_enabled} disabled={!u.active || saving}
                            onClick={() => toggleEmail(u)} title={u.email ? '' : 'No email on file'}
                            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors disabled:opacity-40 ${u.is_email_enabled ? 'bg-green-500' : 'bg-gray-300'}`}>
                            <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${u.is_email_enabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                          </button>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex gap-1 justify-end">
                            <button className={editBtn} onClick={() => openEditUser(u)}>Edit</button>
                            {u.active
                              ? <button className={delBtn} onClick={() => setUserActive(u, false)}>Deactivate</button>
                              : <button className={okBtn} onClick={() => setUserActive(u, true)}>Reactivate</button>}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {users.length === 0 && userFormFor !== c.id && (
                      <tr><td colSpan={6} className="px-3 py-4 text-center text-gray-400 text-sm">
                        No users yet. A company appears in pricing once it has at least one user.
                      </td></tr>
                    )}
                    {userFormFor === c.id && userEditId === null && userFormRow(c.id)}
                  </tbody>
                </table>
                {userFormFor !== c.id && c.active && (
                  <div className="px-3 py-2 border-t border-gray-100">
                    <button className="text-sm text-blue-600 hover:underline" onClick={() => openAddUser(c.id)}>+ Add user</button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default CompaniesSection;
