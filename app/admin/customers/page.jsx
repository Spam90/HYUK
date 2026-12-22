'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Search, Phone, ShoppingBag, DollarSign, Trophy, RefreshCw, X, Calendar, Users, ArrowLeft, TrendingUp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { getOrders } from '@/lib/orders';
import { getDbStatus } from '@/lib/db-status';

export const dynamic = 'force-dynamic';

const MEDALLAS = ['🥇', '🥈', '🥉'];
const TIER_BG = ['bg-[#f8faf5]', 'bg-[#fbfcf9]', 'bg-white'];

export default function CustomersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedPhone, setSelectedPhone] = useState(null);
  const [supabase, setSupabase] = useState(null);

  useEffect(() => {
    import('@/lib/supabase/client').then(({ createClient }) => setSupabase(createClient()));
  }, []);

  const loadOrders = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      // Si la tabla orders no existe, no la consultamos (evita 404 en consola)
      const db = await getDbStatus();
      if (!db.ordersTable) {
        setOrders([]);
        setLoading(false);
        return;
      }
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push('/login'); return; }
      const result = await getOrders(user.id);
      setOrders(result.success ? result.orders : []);
    } catch (e) {
      console.error('Error cargando clientes:', e);
      setOrders([]);
    } finally { setLoading(false); }
  }, [supabase, router]);
  useEffect(() => { if (supabase) loadOrders(); }, [supabase, loadOrders]);

  const customers = useMemo(() => {
    const map = new Map();
    (orders || []).forEach((o) => {
      const phone = (o.customer_phone || '').trim();
      if (!phone) return;
      const pc = phone.replace(/\D/g, '');
            const cur = map.get(pc) || { phone, pc, name: o.customer_name || '—', orders: 0, spent: 0, lastDate: null };
      cur.orders += 1;
      cur.spent += parseFloat(o.total_amount || 0);
      if (o.created_at && (!cur.lastDate || new Date(o.created_at) > new Date(cur.lastDate))) cur.lastDate = o.created_at;
      if ((o.customer_name || '').trim() && (cur.name === '—' || !cur.name)) cur.name = o.customer_name;
      map.set(pc, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.spent - a.spent);
  }, [orders]);

  const filtered = customers.filter((c) => {
    const q = (searchTerm || '').toLowerCase();
    if (!q) return true;
    return c.name?.toLowerCase().includes(q) || c.phone?.includes(q);
  });

  const formatMoney = (v) => new Intl.NumberFormat('es-DO', { style: 'currency', currency: 'DOP', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(v || 0);
  const openWhatsApp = (phone) => {
    const clean = String(phone || '').replace(/\D/g, '');
    if (!clean) return;
    const msg = '¡Hola! 🎉 Tenemos una promoción especial para vosotros. ¿Te interesa?';
    window.open(`https://wa.me/${clean}?text=${encodeURIComponent(msg)}`, '_blank');
  };
  const customerOrders = (pc) => orders.filter((o) => String(o.customer_phone || '').replace(/\D/g, '') === pc);
  const totalSpent = customers.reduce((sum, customer) => sum + customer.spent, 0);
  const repeatCustomers = customers.filter((customer) => customer.orders > 1).length;

  return (
    <div className="min-h-screen bg-[#f4f6f3] text-[#18231e] dark:bg-[#0c1310] dark:text-[#edf4ef]">
      <header className="border-b border-[#e2e9e2] bg-white/90 backdrop-blur-xl dark:border-zinc-800 dark:bg-[#101914]/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-5 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <button onClick={() => router.back()} aria-label="Volver" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#e2e9e2] bg-white text-[#64736a] transition hover:bg-[#f3f6f2] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"><ArrowLeft className="h-4 w-4" /></button>
            <div className="min-w-0">
              <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-400">Relaciones con clientes</p>
              <h1 className="text-2xl font-semibold tracking-tight text-[#17231d] dark:text-white sm:text-3xl">Clientes</h1>
              <p className="mt-0.5 hidden text-sm text-[#7a887e] sm:block">Conoce quiénes compran y cómo evoluciona su relación con tu tienda.</p>
            </div>
          </div>
          <button onClick={loadOrders} disabled={loading} aria-label="Actualizar clientes" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#e2e9e2] bg-white text-[#64736a] transition hover:bg-[#f3f6f2] disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800" title="Actualizar"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
        <section className="mb-7 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <article className="flex items-center gap-4 rounded-2xl border border-[#e2e9e2] bg-white p-4 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19]"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#edf4ee] text-[#315c3e] dark:bg-emerald-950/50 dark:text-emerald-300"><Users className="h-5 w-5" /></div><div><p className="text-xs font-medium text-[#7a887e] dark:text-zinc-400">Clientes identificados</p><p className="mt-0.5 text-2xl font-semibold tabular-nums">{customers.length}</p></div></article>
          <article className="flex items-center gap-4 rounded-2xl border border-[#e2e9e2] bg-white p-4 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19]"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"><TrendingUp className="h-5 w-5" /></div><div><p className="text-xs font-medium text-[#7a887e] dark:text-zinc-400">Clientes recurrentes</p><p className="mt-0.5 text-2xl font-semibold tabular-nums">{repeatCustomers}</p></div></article>
          <article className="flex items-center gap-4 rounded-2xl border border-[#e2e9e2] bg-white p-4 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19]"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#f1f2ef] text-[#66756a] dark:bg-zinc-800 dark:text-zinc-300"><DollarSign className="h-5 w-5" /></div><div><p className="text-xs font-medium text-[#7a887e] dark:text-zinc-400">Gasto acumulado</p><p className="mt-0.5 text-2xl font-semibold tabular-nums">{formatMoney(totalSpent)}</p></div></article>
        </section>

        <section className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div><h2 className="text-lg font-semibold tracking-tight">Directorio de clientes</h2><p className="mt-0.5 text-sm text-[#7a887e] dark:text-zinc-400">Ordenado por gasto acumulado · {filtered.length} resultados</p></div>
          <div className="relative w-full sm:max-w-sm">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a968d]" />
            <input value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Buscar nombre o WhatsApp..." className="w-full rounded-xl border border-[#dfe7df] bg-white py-3 pl-10 pr-4 text-sm text-[#18231e] shadow-sm outline-none transition placeholder:text-[#9aa59d] focus:border-emerald-600 focus:ring-4 focus:ring-emerald-700/10 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white" />
          </div>
        </section>

                {loading ? (
          <div className="rounded-2xl border border-[#e2e9e2] bg-white py-16 text-center dark:border-zinc-800 dark:bg-[#141e19]"><div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-emerald-700 border-t-transparent dark:border-emerald-300" /><p className="mt-4 text-sm text-[#7a887e] dark:text-zinc-400">Cargando clientes...</p></div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#cbd8cc] bg-white px-6 py-16 text-center dark:border-zinc-700 dark:bg-[#141e19]">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#edf4ee] text-[#53745a] dark:bg-zinc-800 dark:text-emerald-300"><Users className="h-7 w-7" /></div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">Tus mejores clientes aparecerán aquí</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 max-w-sm">
              Cuando tus clientes hagan pedidos por WhatsApp, los verás agrupados aquí con sus números y cuánto han gastado.
            </p>
            <button onClick={() => router.push('/admin/orders')} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#1e3b29] px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#2a5038] dark:bg-emerald-300 dark:text-[#102016]">
              Ver pedidos entrantes
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-[#e2e9e2] bg-white shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19]">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="bg-[#f5f8f4] text-left dark:bg-zinc-900/70">
                  <th className="px-5 py-3.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#849087]">#</th>
                  <th className="px-5 py-3.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#849087]">Cliente</th>
                  <th className="px-5 py-3.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#849087]">WhatsApp</th>
                  <th className="px-5 py-3.5 text-center text-[10px] font-bold uppercase tracking-[0.14em] text-[#849087]">Total Pedidos</th>
                  <th className="px-5 py-3.5 text-right text-[10px] font-bold uppercase tracking-[0.14em] text-[#849087]">Dinero Total Gastado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-zinc-800">
                {filtered.map((c, idx) => {
                  const isTop3 = idx < 3;
                  return (
                    <tr
                      key={c.pc}
                      onClick={() => setSelectedPhone(c)}
                      className={`cursor-pointer border-t border-[#edf1ec] transition-colors hover:bg-[#f7faf6] dark:border-zinc-800 dark:hover:bg-zinc-900/70 ${isTop3 ? TIER_BG[idx] : ''}`}
                    >
                      <td className="px-5 py-3.5">
                        {isTop3 && (
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-yellow-100 dark:bg-zinc-700 text-sm">{MEDALLAS[idx]}</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-white shrink-0 ${isTop3 ? 'bg-gradient-to-r from-yellow-400 to-yellow-300 text-black' : 'bg-gray-300 dark:bg-zinc-700'}`}>
                            {c.name?.charAt(0)?.toUpperCase() || '—'}
                          </span>
                          <span className="font-medium text-gray-900 dark:text-white truncate">{c.name}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <button
                          onClick={(e) => { e.stopPropagation(); openWhatsApp(c.phone); }}
                          className="flex items-center gap-1.5 text-sm text-primary hover:underline font-mono"
                        >
                          <Phone className="w-3.5 h-3.5" /> {c.phone}
                        </button>
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        <span className="inline-flex min-w-8 items-center justify-center rounded-lg bg-[#edf4ee] px-2.5 py-1.5 text-xs font-bold text-[#315c3e] dark:bg-emerald-950/50 dark:text-emerald-300">{c.orders}</span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <span className={`font-bold ${isTop3 ? 'text-yellow-600 dark:text-yellow-400' : 'text-gray-900 dark:text-gray-300'}`}>
                          {formatMoney(c.spent)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>

            {selectedPhone && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50"
          onClick={() => setSelectedPhone(null)}
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.96, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={`Historial de ${selectedPhone.name}`}
            className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-[1.75rem] border border-black/5 bg-white shadow-2xl dark:border-white/10 dark:bg-[#141e19]"
          >
            <div className="flex items-center justify-between border-b border-[#e8eee7] px-6 py-5 dark:border-zinc-800">
              <div>
                <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">Ficha de cliente</p>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{selectedPhone.name}</h3>
                <p className="mt-0.5 text-sm text-gray-500">{selectedPhone.phone}</p>
              </div>
              <button
                onClick={() => setSelectedPhone(null)}
                className="rounded-xl p-2.5 text-gray-500 transition hover:bg-gray-100 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5 text-gray-500 dark:text-gray-400" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-6">
              <div className="flex items-center justify-between mb-4">
                <h4 className="font-bold text-gray-900 dark:text-white">Historial de pedidos</h4>
                <span className="text-xs text-gray-500 dark:text-gray-400">{selectedPhone.orders} pedido(s)</span>
              </div>
              {customerOrders(selectedPhone.pc).length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">No hay pedidos registrados.</p>
              ) : (
                <div className="space-y-3">
                  {customerOrders(selectedPhone.pc).map((o) => (
                    <div
                      key={o.id}
                      className="rounded-2xl border border-[#e8eee7] bg-[#f8faf7] p-4 dark:border-zinc-800 dark:bg-zinc-900/70"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-mono text-xs text-gray-500 dark:text-gray-400">#{String(o.id).slice(0, 8)}</span>
                        <span className="text-xs text-gray-500 dark:text-gray-400">
                          {new Date(o.created_at).toLocaleDateString('es-DO', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400">
                          <ShoppingBag className="w-3.5 h-3.5" />
                          {Array.isArray(o.items) ? o.items.length : 0} productos ·{' '}
                          {o.status === 'completed'
                            ? 'Completado'
                            : o.status === 'pending'
                            ? 'Pendiente'
                            : o.status === 'preparing'
                            ? 'En preparación'
                            : 'Cancelado'}
                        </div>
                        <span className="font-bold text-primary">{formatMoney(o.total_amount)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </div>
  );
}
