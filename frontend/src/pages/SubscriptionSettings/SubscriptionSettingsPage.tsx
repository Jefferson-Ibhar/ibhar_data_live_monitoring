import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Plug,
  Plus,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
import { adminKey, subscriptionsApi } from '../../services/subscriptionsApi';
import type { ApiResult, TestResult } from '../../services/subscriptionsApi';
import type { CatalogProvider, ServiceSubscription, SubscriptionCatalog, SubscriptionSeverity } from '../../types';

type LockState = 'checking' | 'locked' | 'unlocked';

const CHIP: Record<SubscriptionSeverity, string> = {
  ok: 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700',
  unknown: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  warning: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700',
  critical: 'bg-red-50 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-700',
  expired: 'bg-red-100 text-red-900 border-red-400 dark:bg-red-950 dark:text-red-200 dark:border-red-600'
};
const CHIP_LABEL: Record<SubscriptionSeverity, string> = {
  ok: 'Healthy',
  unknown: 'Not set up',
  warning: 'Renew soon',
  critical: 'Critical',
  expired: 'Expired'
};

const inputCls =
  'w-full rounded-xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500 disabled:opacity-60';
const btnPrimary =
  'inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-extrabold';
const btnGhost =
  'inline-flex items-center gap-2 px-3 py-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 text-sm font-extrabold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed';

const Toggle: React.FC<{ on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }> = ({ on, onChange, disabled, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    title={disabled ? 'Unlock editing to change this' : label}
    disabled={disabled}
    onClick={() => onChange(!on)}
    className={`relative w-11 h-6 rounded-full shrink-0 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${on ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}
  >
    <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
  </button>
);

const Label: React.FC<{ text: string; children: React.ReactNode; hint?: string }> = ({ text, children, hint }) => (
  <label className="block">
    <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">{text}</span>
    {children}
    {hint && <span className="block mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">{hint}</span>}
  </label>
);

// --------------------------------------------------------------------------------------------------
// Add / edit dialog
// --------------------------------------------------------------------------------------------------
interface FormState {
  display_name: string;
  plan: string;
  expires_at: string;
  balance: string;
  balance_unit: string;
  seats_total: string;
  seats_used: string;
  expiry_warning_days: string;
  expiry_critical_days: string;
  alert_repeat_hours: string;
  balance_warning: string;
  balance_critical: string;
  runway_warning_days: string;
  runway_critical_days: string;
  vendor_url: string;
  notes: string;
}

const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
const num = (v: string) => (v.trim() === '' ? null : Number(v));

const initialForm = (sub: ServiceSubscription | null): FormState => ({
  display_name: sub?.display_name ?? '',
  plan: sub?.plan ?? '',
  expires_at: sub?.expires_at ? sub.expires_at.slice(0, 10) : '',
  balance: str(sub?.balance),
  balance_unit: sub?.balance_unit ?? '',
  seats_total: str(sub?.seats_total),
  seats_used: str(sub?.seats_used),
  expiry_warning_days: str(sub?.thresholds.expiry_warning_days ?? 30),
  expiry_critical_days: str(sub?.thresholds.expiry_critical_days ?? 2),
  alert_repeat_hours: str(sub?.thresholds.alert_repeat_hours ?? 6),
  balance_warning: str(sub?.thresholds.balance_warning),
  balance_critical: str(sub?.thresholds.balance_critical),
  runway_warning_days: str(sub?.thresholds.runway_warning_days ?? 14),
  runway_critical_days: str(sub?.thresholds.runway_critical_days ?? 5),
  vendor_url: sub?.vendor_url ?? '',
  notes: sub?.notes ?? ''
});

const credentialDefaults = (spec: CatalogProvider | undefined, sub: ServiceSubscription | null): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const f of spec?.fields ?? []) {
    const saved = sub?.credentials.fields.find((c) => c.name === f.name);
    out[f.name] = saved && !f.secret && saved.value ? saved.value : f.default;
  }
  return out;
};

const ServiceForm: React.FC<{
  catalog: SubscriptionCatalog;
  sub: ServiceSubscription | null;
  onClose: () => void;
  onSaved: () => void;
  onAuthFail: (res: ApiResult<unknown>) => void;
}> = ({ catalog, sub, onClose, onSaved, onAuthFail }) => {
  const editing = sub !== null;
  const [category, setCategory] = useState(sub?.category ?? 'sms');
  const providersInCategory = useMemo(
    () => catalog.providers.filter((p) => p.categories.includes(category)).sort((a, b) => Number(a.manual) - Number(b.manual) || a.label.localeCompare(b.label)),
    [catalog, category]
  );
  const [providerKey, setProviderKey] = useState(sub?.provider ?? providersInCategory[0]?.key ?? '');
  const spec = catalog.providers.find((p) => p.key === providerKey);
  const [initial] = useState<FormState>(() => initialForm(sub));
  const [form, setForm] = useState<FormState>(initial);
  const [nameTouched, setNameTouched] = useState(editing);
  const [creds, setCreds] = useState<Record<string, string>>(() => credentialDefaults(catalog.providers.find((p) => p.key === (sub?.provider ?? providersInCategory[0]?.key)), sub));
  const [clearCreds, setClearCreds] = useState(false);
  const [monitored, setMonitored] = useState(sub?.is_monitored ?? true);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const chooseCategory = (value: string) => {
    setCategory(value);
    const first = catalog.providers.filter((p) => p.categories.includes(value)).sort((a, b) => Number(a.manual) - Number(b.manual) || a.label.localeCompare(b.label))[0];
    chooseProvider(first?.key ?? '');
  };
  const chooseProvider = (key: string) => {
    setProviderKey(key);
    const next = catalog.providers.find((p) => p.key === key);
    setCreds(credentialDefaults(next, null));
    setTestResult(null);
    if (!nameTouched) setForm((f) => ({ ...f, display_name: next?.label ?? '' }));
  };
  useEffect(() => {
    if (!editing && !nameTouched && spec) setForm((f) => (f.display_name ? f : { ...f, display_name: spec.label }));
  }, [editing, nameTouched, spec]);

  const enteredCreds = () => Object.fromEntries(Object.entries(creds).filter(([, v]) => v.trim() !== ''));

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await subscriptionsApi.test({ provider: providerKey, service: sub?.service, credentials: enteredCreds() }, adminKey.get());
    setTesting(false);
    if (res.status === 401) return onAuthFail(res);
    setTestResult(res.data ?? { success: false, error: res.error });
  };

  const save = async () => {
    if (!spec) return;
    setSaving(true);
    setError('');
    const body: Record<string, unknown> = {
      display_name: form.display_name.trim() || spec.label,
      category,
      vendor_url: form.vendor_url.trim(),
      notes: form.notes,
      is_monitored: monitored,
      credentials: enteredCreds()
    };
    // Values an API refresh would overwrite are only sent when edited, so saving does not log fake readings.
    const maybe = (key: keyof FormState, value: unknown) => {
      if (!editing || form[key] !== initial[key]) body[key] = value;
    };
    maybe('plan', form.plan);
    maybe('expires_at', form.expires_at || null);
    maybe('balance', num(form.balance));
    maybe('balance_unit', form.balance_unit);
    maybe('seats_total', num(form.seats_total));
    maybe('seats_used', num(form.seats_used));
    body.balance_warning = num(form.balance_warning);
    body.balance_critical = num(form.balance_critical);
    for (const k of ['expiry_warning_days', 'expiry_critical_days', 'alert_repeat_hours', 'runway_warning_days', 'runway_critical_days'] as const) {
      if (form[k].trim() !== '') body[k] = Number(form[k]);
    }
    if (editing) {
      if (clearCreds && Object.keys(enteredCreds()).length === 0) body.clear_credentials = true;
    } else {
      body.provider = providerKey;
    }
    const res = editing ? await subscriptionsApi.update(sub!.service, body, adminKey.get()) : await subscriptionsApi.create(body, adminKey.get());
    setSaving(false);
    if (res.status === 401) return onAuthFail(res);
    if (!res.ok) return setError(res.error);
    onSaved();
  };

  const savedField = (name: string) => sub?.credentials.fields.find((c) => c.name === name);
  const hasApi = spec ? !spec.manual : false;

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/60" onClick={onClose}>
      <div data-lenis-prevent onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl max-h-[94vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-heading font-extrabold text-lg text-slate-900 dark:text-white">{editing ? `Edit ${sub!.display_name}` : 'Add a service'}</h3>
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"><X className="w-5 h-5" /></button>
        </div>

        {/* 1. what */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Label text="Category">
            <select className={inputCls} value={category} disabled={editing} onChange={(e) => chooseCategory(e.target.value)}>
              {catalog.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </Label>
          <Label text="Provider">
            <select className={inputCls} value={providerKey} disabled={editing} onChange={(e) => chooseProvider(e.target.value)}>
              {providersInCategory.map((p) => <option key={p.key} value={p.key}>{p.label}{p.manual ? ' - manual' : ''}</option>)}
            </select>
          </Label>
          <div className="sm:col-span-2">
            <Label text="Name shown on the page" hint="Use a clear name if you have more than one account, e.g. “Gupshup – OTP”.">
              <input className={inputCls} value={form.display_name} placeholder={spec?.label} onChange={(e) => { setNameTouched(true); set('display_name')(e); }} />
            </Label>
          </div>
        </div>
        {spec && (
          <p className="mt-2 text-xs font-semibold text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2">
            <span>{hasApi ? 'Balance / expiry are read from the provider API.' : 'This provider has no API - you enter the values below and update them when you renew.'}</span>
            {spec.note && <span className="text-slate-500 dark:text-slate-400">{spec.note}</span>}
            {!spec.verified && hasApi && <span className="text-amber-700 dark:text-amber-300">Not verified against a live account - use “Test connection”.</span>}
            {spec.doc_url && <a href={spec.doc_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400">API docs <ExternalLink className="w-3 h-3" /></a>}
          </p>
        )}

        {/* 2. credentials (generated from the catalog) */}
        {hasApi && spec && spec.fields.length > 0 && (
          <section className="mt-5">
            <h4 className="mb-2 text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><KeyRound className="w-3.5 h-3.5" /> Credentials</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {spec.fields.map((f) => {
                const saved = savedField(f.name);
                const placeholder = f.secret && saved?.set ? '•••••••• saved - leave blank to keep' : f.secret && saved?.from_env ? 'using value from backend/.env' : f.placeholder;
                return (
                  <Label key={f.name} text={`${f.label}${f.required ? '' : ' (optional)'}`}>
                    {f.options.length > 0 ? (
                      <select className={inputCls} value={creds[f.name] ?? ''} onChange={(e) => setCreds((c) => ({ ...c, [f.name]: e.target.value }))}>
                        {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    ) : (
                      <input
                        className={inputCls}
                        type={f.secret ? 'password' : 'text'}
                        autoComplete="off"
                        spellCheck={false}
                        value={creds[f.name] ?? ''}
                        placeholder={placeholder}
                        onChange={(e) => setCreds((c) => ({ ...c, [f.name]: e.target.value }))}
                      />
                    )}
                  </Label>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Stored encrypted on the server and never shown again after saving.
              {editing && sub!.credentials.fields.some((c) => c.set) && (
                <label className="ml-2 inline-flex items-center gap-1.5 cursor-pointer text-red-700 dark:text-red-300">
                  <input type="checkbox" checked={clearCreds} onChange={(e) => setClearCreds(e.target.checked)} /> remove saved credentials
                </label>
              )}
            </p>
            {sub?.credentials.unreadable && <p className="mt-1 text-xs font-bold text-red-600">Saved credentials can no longer be decrypted - enter them again.</p>}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="button" onClick={runTest} disabled={testing} className={btnGhost}>
                {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plug className="w-4 h-4" />} Test connection
              </button>
              {testResult && (testResult.success ? (
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 flex-wrap">
                  <CheckCircle2 className="w-4 h-4" /> Connected
                  {testResult.result?.balance !== undefined && <span>· balance {testResult.result.balance} {testResult.result.balance_unit}</span>}
                  {testResult.result?.expires_at && <span>· expires {new Date(testResult.result.expires_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</span>}
                  {testResult.result?.seats_total !== undefined && <span>· {testResult.result.seats_used ?? '?'}/{testResult.result.seats_total} licences</span>}
                </span>
              ) : (
                <span className="text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> {testResult.error}</span>
              ))}
            </div>
          </section>
        )}

        {/* 3. values */}
        <section className="mt-5">
          <h4 className="mb-2 text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">{hasApi ? 'Values (filled from the API; edit only to override)' : 'Values you maintain'}</h4>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="col-span-2 sm:col-span-3"><Label text="Plan"><input className={inputCls} value={form.plan} onChange={set('plan')} /></Label></div>
            <Label text="Expiry / renewal date"><input type="date" className={inputCls} value={form.expires_at} onChange={set('expires_at')} /></Label>
            <Label text="Balance"><input type="number" className={inputCls} value={form.balance} onChange={set('balance')} /></Label>
            <Label text="Balance unit"><input className={inputCls} value={form.balance_unit} onChange={set('balance_unit')} placeholder="INR, USD, credits" /></Label>
            <Label text="Licences bought"><input type="number" className={inputCls} value={form.seats_total} onChange={set('seats_total')} /></Label>
            <Label text="Licences used"><input type="number" className={inputCls} value={form.seats_used} onChange={set('seats_used')} /></Label>
          </div>
        </section>

        {/* 4. alert rules */}
        <section className="mt-5">
          <h4 className="mb-2 text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">When to alert</h4>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Label text="Warn before expiry (days)"><input type="number" className={inputCls} value={form.expiry_warning_days} onChange={set('expiry_warning_days')} /></Label>
            <Label text="Critical before expiry (days)" hint="Alerts start here"><input type="number" className={inputCls} value={form.expiry_critical_days} onChange={set('expiry_critical_days')} /></Label>
            <Label text="Repeat critical every (hours)" hint="0 = alert once"><input type="number" className={inputCls} value={form.alert_repeat_hours} onChange={set('alert_repeat_hours')} /></Label>
            <Label text="Balance warning below"><input type="number" className={inputCls} value={form.balance_warning} onChange={set('balance_warning')} /></Label>
            <Label text="Balance critical below"><input type="number" className={inputCls} value={form.balance_critical} onChange={set('balance_critical')} /></Label>
            <div />
            <Label text="Runs out in (days) - warning"><input type="number" className={inputCls} value={form.runway_warning_days} onChange={set('runway_warning_days')} /></Label>
            <Label text="Runs out in (days) - critical"><input type="number" className={inputCls} value={form.runway_critical_days} onChange={set('runway_critical_days')} /></Label>
          </div>
        </section>

        {/* 5. extras */}
        <section className="mt-5 grid grid-cols-1 gap-3">
          <Label text="Billing console link (optional)"><input className={inputCls} value={form.vendor_url} onChange={set('vendor_url')} placeholder="https://..." /></Label>
          <Label text="Notes"><textarea rows={2} className={inputCls} value={form.notes} onChange={set('notes')} /></Label>
          <label className="flex items-center gap-3 text-sm font-extrabold text-slate-800 dark:text-slate-200">
            <Toggle on={monitored} onChange={setMonitored} label="Show on the Subscriptions page and alert" /> Show on the Subscriptions page and alert
          </label>
        </section>

        {error && <p className="mt-4 text-sm font-bold text-red-600">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className={btnGhost}>Cancel</button>
          <button onClick={save} disabled={saving || !spec} className={btnPrimary}>{saving && <Loader2 className="w-4 h-4 animate-spin" />}{saving ? 'Saving…' : editing ? 'Save changes' : 'Add service'}</button>
        </div>
      </div>
    </div>
  );
};

// --------------------------------------------------------------------------------------------------
// Page
// --------------------------------------------------------------------------------------------------
export const SubscriptionSettingsPage: React.FC = () => {
  const [lock, setLock] = useState<LockState>('checking');
  const [gated, setGated] = useState(false); // true only when the server has SUBSCRIPTIONS_ADMIN_KEY set
  const [keyInput, setKeyInput] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [services, setServices] = useState<ServiceSubscription[]>([]);
  const [catalog, setCatalog] = useState<SubscriptionCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [form, setForm] = useState<{ sub: ServiceSubscription | null } | null>(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const res = await subscriptionsApi.list(true);
    if (res.ok && res.data?.success) {
      setServices(res.data.data);
      setOffline(false);
    } else {
      setOffline(true);
    }
    setLoading(false);
  }, []);

  const applyCheck = useCallback((res: ApiResult<{ gated?: boolean }>, hadKey: boolean) => {
    if (res.ok) {
      setGated(Boolean(res.data?.gated));
      setLock('unlocked');
    } else {
      if (hadKey) adminKey.clear();
      setGated(true);
      setLock('locked');
    }
  }, []);

  useEffect(() => {
    (async () => {
      const [cat, check] = await Promise.all([subscriptionsApi.catalog(), subscriptionsApi.adminCheck(adminKey.get())]);
      if (cat.ok && cat.data) setCatalog(cat.data);
      applyCheck(check, adminKey.get() !== '');
    })();
    load();
  }, [applyCheck, load]);

  const authFailed = (res: ApiResult<unknown>) => {
    setForm(null);
    adminKey.clear();
    setGated(true);
    setLock('locked');
    setNotice(res.error || 'The admin key was rejected - unlock again.');
  };

  const unlock = async () => {
    const key = keyInput.trim();
    if (!key) return;
    setUnlockError('');
    const res = await subscriptionsApi.adminCheck(key);
    if (res.ok) {
      adminKey.set(key);
      setKeyInput('');
      setNotice('');
      setLock('unlocked');
    } else {
      setUnlockError(res.error || 'Wrong admin key');
    }
  };

  const toggleMonitored = async (sub: ServiceSubscription, value: boolean) => {
    const res = await subscriptionsApi.update(sub.service, { is_monitored: value }, adminKey.get());
    if (res.status === 401) return authFailed(res);
    if (res.ok) load();
    else setNotice(res.error);
  };

  const remove = async (sub: ServiceSubscription) => {
    if (!window.confirm(`Delete “${sub.display_name}”? Its saved credentials and history are removed.`)) return;
    const res = await subscriptionsApi.remove(sub.service, adminKey.get());
    if (res.status === 401) return authFailed(res);
    if (res.ok) load();
    else setNotice(res.error);
  };

  const groups = useMemo(() => {
    const map = new Map<string, ServiceSubscription[]>();
    for (const s of [...services].sort((a, b) => a.category_label.localeCompare(b.category_label) || a.display_name.localeCompare(b.display_name))) {
      map.set(s.category_label, [...(map.get(s.category_label) ?? []), s]);
    }
    return [...map.entries()];
  }, [services]);

  const editable = lock === 'unlocked';
  const monitoredCount = services.filter((s) => s.is_monitored).length;

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading font-extrabold text-2xl text-textLight-heading dark:text-textNight-heading">SUBSCRIPTION SERVICES</h2>
          <p className="text-xs text-textLight-secondary dark:text-textNight-secondary mt-0.5">
            Choose which services are monitored, enter their credentials, and set when to alert. {monitoredCount} of {services.length} shown on the <Link to="/subscriptions" className="text-blue-600 dark:text-blue-400 font-bold">Subscriptions page</Link>.
          </p>
        </div>
        <button className={btnPrimary} disabled={!editable || !catalog} onClick={() => setForm({ sub: null })} title={editable ? 'Add a service' : 'Enter the admin key first'}>
          <Plus className="w-4 h-4" /> Add service
        </button>
      </div>

      {/* optional key gate - only appears when SUBSCRIPTIONS_ADMIN_KEY is set on the server */}
      {lock === 'unlocked' && gated ? (
        <div className="rounded-2xl border-2 border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 flex items-center justify-between gap-3">
          <p className="text-sm font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-2"><ShieldCheck className="w-4 h-4" /> Editing unlocked for this browser tab</p>
          <button className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 underline" onClick={() => { adminKey.clear(); setLock('locked'); }}>Lock</button>
        </div>
      ) : lock === 'locked' ? (
        <div className="rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
          <p className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2"><Lock className="w-4 h-4" /> Enter the admin key to add or change services</p>
          <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); unlock(); }}>
            <input type="password" autoComplete="off" className={`${inputCls} max-w-sm`} placeholder="Admin key" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} />
            <button type="submit" className={btnPrimary} disabled={!keyInput.trim()}><KeyRound className="w-4 h-4" /> Unlock</button>
          </form>
          {unlockError && <p className="mt-2 text-xs font-bold text-red-600">{unlockError}</p>}
        </div>
      ) : null}

      {notice && (
        <div className="rounded-2xl border-2 border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-3 text-sm font-bold text-red-800 dark:text-red-300 flex items-start justify-between gap-3">
          <span>{notice}</span>
          <button aria-label="Dismiss" onClick={() => setNotice('')}><X className="w-4 h-4" /></button>
        </div>
      )}
      {offline && <div className="rounded-2xl border-2 border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-3 text-sm font-bold text-red-800 dark:text-red-300">Could not reach the backend.</div>}

      {/* list */}
      {loading ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />)}</div>
      ) : services.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-8 text-center">
          <p className="font-extrabold text-slate-800 dark:text-slate-200">No services yet</p>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Click “Add service” to start monitoring a balance or renewal date.</p>
        </div>
      ) : (
        groups.map(([label, items]) => (
          <section key={label}>
            <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</h3>
            <div className="space-y-2">
              {items.map((s) => (
                <div key={s.service} className={`rounded-2xl border-2 border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:p-4 flex flex-wrap items-center gap-3 ${s.is_monitored ? '' : 'opacity-60'}`}>
                  <Toggle on={s.is_monitored} disabled={!editable} onChange={(v) => toggleMonitored(s, v)} label={`Show ${s.display_name} on the Subscriptions page`} />
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="font-extrabold text-slate-900 dark:text-white truncate">{s.display_name}</p>
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
                      {s.provider_label} · {s.source === 'api' ? 'live from API' : s.api_supported ? 'API credentials not entered - manual' : 'manual entry'}
                    </p>
                    {s.last_status === 'error' && <p className="text-xs font-bold text-red-600 dark:text-red-400 truncate" title={s.last_error}>{s.last_error}</p>}
                  </div>
                  {s.is_monitored && <span className={`rounded-full border-2 px-2.5 py-1 text-[11px] font-black uppercase tracking-wider ${CHIP[s.severity]}`}>{CHIP_LABEL[s.severity]}</span>}
                  <div className="flex gap-2">
                    <button className={btnGhost} disabled={!editable || !catalog} onClick={() => setForm({ sub: s })} title="Edit"><Pencil className="w-4 h-4" /><span className="hidden sm:inline">Edit</span></button>
                    <button className={`${btnGhost} text-red-700 dark:text-red-300`} disabled={!editable} onClick={() => remove(s)} title="Delete" aria-label={`Delete ${s.display_name}`}><Trash2 className="w-4 h-4" /></button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))
      )}

      {form && catalog && (
        <ServiceForm
          catalog={catalog}
          sub={form.sub}
          onClose={() => setForm(null)}
          onSaved={() => { setForm(null); load(); }}
          onAuthFail={authFailed}
        />
      )}
    </motion.div>
  );
};
