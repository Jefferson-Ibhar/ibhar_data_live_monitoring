import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Mail,
  MessageSquare,
  RefreshCw,
  Users,
  Video,
  Wallet,
  Bot,
  CircleHelp,
  Cloud,
  Globe,
  Phone,
  Settings2
} from 'lucide-react';
import { Card } from '../../components/common/Card';
import { apiService } from '../../services/api';
import type { ServiceSubscription, SubscriptionSeverity, SubscriptionsResponse } from '../../types';

const CATEGORY_ICONS: Record<string, React.ElementType> = {
  sms: MessageSquare,
  whatsapp: MessageSquare,
  voice: Phone,
  email_business: Mail,
  email_transactional: Mail,
  collaboration: Video,
  ai_tools: Bot,
  domains_ssl: Globe,
  cloud: Cloud
};

const SEVERITY_STYLE: Record<SubscriptionSeverity, { label: string; chip: string; bar: string; card: 'top-sage' | 'top-yellow' | 'top-peach' | 'top-blue' }> = {
  ok: { label: 'Healthy', chip: 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700', bar: 'bg-emerald-500', card: 'top-sage' },
  unknown: { label: 'Not set up', chip: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700', bar: 'bg-slate-400', card: 'top-blue' },
  warning: { label: 'Renew soon', chip: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700', bar: 'bg-amber-500', card: 'top-yellow' },
  critical: { label: 'Critical', chip: 'bg-red-50 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-700', bar: 'bg-red-600', card: 'top-peach' },
  expired: { label: 'Expired', chip: 'bg-red-100 text-red-900 border-red-400 dark:bg-red-950 dark:text-red-200 dark:border-red-600', bar: 'bg-red-700', card: 'top-peach' }
};

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const formatAgo = (iso: string | null) => {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
};

const formatMoney = (n: number | null, unit: string) =>
  n === null ? '—' : `${unit === 'INR' ? '₹' : unit === 'USD' ? '$' : ''}${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}${unit && unit !== 'INR' && unit !== 'USD' ? ` ${unit}` : ''}`;

const SeverityChip: React.FC<{ severity: SubscriptionSeverity }> = ({ severity }) => (
  <span className={`inline-flex items-center gap-1.5 rounded-full border-2 px-2.5 py-1 text-[11px] font-black uppercase tracking-wider ${SEVERITY_STYLE[severity].chip}`}>
    {severity === 'ok' ? <CheckCircle2 className="w-3.5 h-3.5" /> : severity === 'unknown' ? <CircleHelp className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
    {SEVERITY_STYLE[severity].label}
  </span>
);

const Meter: React.FC<{ percent: number; severity: SubscriptionSeverity }> = ({ percent, severity }) => (
  <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
    <div className={`h-full rounded-full transition-all duration-500 ${SEVERITY_STYLE[severity].bar}`} style={{ width: `${Math.max(2, Math.min(100, percent))}%` }} />
  </div>
);

const Stat: React.FC<{ icon: React.ElementType; label: string; value: string; hint?: string }> = ({ icon: Icon, label, value, hint }) => (
  <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 min-w-0">
    <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
      <Icon className="w-3.5 h-3.5" /> {label}
    </div>
    <div className="mt-1 text-lg font-black text-slate-900 dark:text-white truncate">{value}</div>
    {hint && <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">{hint}</div>}
  </div>
);

const ServiceCard: React.FC<{ sub: ServiceSubscription }> = ({ sub }) => {
  const Icon = CATEGORY_ICONS[sub.category] || Wallet;
  const style = SEVERITY_STYLE[sub.severity];
  const showExpiry = sub.expires_at !== null || sub.balance === null;
  const showBalance = sub.balance !== null || sub.service === 'gupshup';
  // Expiry gauge: remaining share of a 365-day plan year, capped.
  const expiryPercent = sub.days_left === null ? 0 : Math.min(100, (Math.max(sub.days_left, 0) / 365) * 100);
  const seatPercent = sub.seats_total ? ((sub.seats_used ?? 0) / sub.seats_total) * 100 : 0;
  const daysLabel = sub.days_left === null ? '—' : sub.days_left < 0 ? `${Math.abs(Math.floor(sub.days_left))}d overdue` : `${Math.floor(sub.days_left)} days`;

  return (
    <Card variant={style.card} className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Icon className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h3 className="font-heading font-extrabold text-lg text-slate-900 dark:text-white truncate">{sub.display_name}</h3>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">{sub.provider_label}{sub.plan ? ` · ${sub.plan}` : ''}</p>
          </div>
        </div>
        <SeverityChip severity={sub.severity} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        {showExpiry && <Stat icon={CalendarClock} label="Expires" value={formatDate(sub.expires_at)} hint={sub.expires_at ? daysLabel : 'Set a renewal date'} />}
        {showBalance && (
          <Stat
            icon={Wallet}
            label="Balance"
            value={formatMoney(sub.balance, sub.balance_unit)}
            hint={sub.runway_days !== null ? `~${Math.floor(sub.runway_days)} days left at ${formatMoney(sub.burn_rate_per_day, sub.balance_unit)}/day` : 'Burn rate needs more readings'}
          />
        )}
        {sub.seats_total !== null && <Stat icon={Users} label="Licences" value={`${sub.seats_used ?? '—'} / ${sub.seats_total}`} />}
      </div>

      {sub.expires_at && (
        <div>
          <div className="flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1"><span>Time remaining</span><span>{daysLabel}</span></div>
          <Meter percent={expiryPercent} severity={sub.severity} />
        </div>
      )}
      {sub.seats_total ? (
        <div>
          <div className="flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1"><span>Licence usage</span><span>{Math.round(seatPercent)}%</span></div>
          <Meter percent={seatPercent} severity={seatPercent >= 100 ? 'warning' : 'ok'} />
        </div>
      ) : null}

      {sub.reasons.length > 0 && (
        <ul className="space-y-1">
          {sub.reasons.map(r => (
            <li key={r} className="text-xs font-bold text-slate-700 dark:text-slate-200 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600" />{r}</li>
          ))}
        </ul>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
          {sub.source === 'api' ? (sub.last_status === 'error' ? 'API error' : 'Live from API') : sub.api_supported ? 'API not configured · manual' : 'Manual entry'} · checked {formatAgo(sub.last_checked_at)}
        </span>
        <div className="flex gap-2 shrink-0">
          {sub.vendor_url && (
            <a href={sub.vendor_url} target="_blank" rel="noreferrer" title="Open billing console" className="p-2 rounded-xl border-2 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
        </div>
      </div>
      {sub.last_status === 'error' && sub.last_error && (
        <p className="text-[11px] font-semibold text-red-700 dark:text-red-300 break-words -mt-2">{sub.last_error}</p>
      )}
    </Card>
  );
};

export const SubscriptionsPage: React.FC = () => {
  const [resp, setResp] = useState<SubscriptionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offline, setOffline] = useState(false);

  const load = useCallback(async () => {
    const res = await apiService.getSubscriptions();
    if (res?.success) { setResp(res); setOffline(false); } else setOffline(true);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    const res = await apiService.refreshSubscriptions();
    if (res?.success) { setResp(res); setOffline(false); } else setOffline(true);
    setRefreshing(false);
  };

  const attention = resp?.summary.needs_attention ?? 0;

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading font-extrabold text-2xl text-textLight-heading dark:text-textNight-heading">SERVICE SUBSCRIPTIONS</h2>
          <p className="text-xs text-textLight-secondary dark:text-textNight-secondary mt-0.5">Balance and expiry of the services you chose to monitor</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/subscription-settings" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl border-2 border-slate-200 dark:border-slate-700 text-sm font-extrabold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800">
            <Settings2 className="w-4 h-4" /> Manage services
          </Link>
          <button onClick={refresh} disabled={refreshing} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-extrabold">
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh now
          </button>
        </div>
      </div>

      {offline && (
        <div className="rounded-2xl border-2 border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-3 text-sm font-bold text-red-800 dark:text-red-300">
          Could not reach the backend{resp ? ' – showing the last loaded data' : ''}.
        </div>
      )}

      {resp && (
        <div className={`rounded-2xl border-2 p-4 flex items-center gap-3 ${attention ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40' : 'border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40'}`}>
          {attention ? <AlertTriangle className="w-6 h-6 text-amber-600" /> : <CheckCircle2 className="w-6 h-6 text-emerald-600" />}
          <p className="text-sm font-extrabold text-slate-900 dark:text-white">
            {attention ? `${attention} service${attention > 1 ? 's need' : ' needs'} attention` : 'All tracked services are in good standing'}
          </p>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {[0, 1, 2, 3].map(i => <div key={i} className="h-64 rounded-3xl bg-slate-200 dark:bg-slate-800 animate-pulse" />)}
        </div>
      ) : resp && resp.data.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-8 text-center">
          <p className="font-extrabold text-slate-800 dark:text-slate-200">No services are being monitored</p>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Choose services and enter their credentials in <Link to="/subscription-settings" className="text-blue-600 dark:text-blue-400 font-bold">Settings → Subscription services</Link>.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {resp?.data.map(sub => <ServiceCard key={sub.service} sub={sub} />)}
        </div>
      )}
    </motion.div>
  );
};
