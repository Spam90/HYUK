'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  TrendingUp, DollarSign, ShoppingBag, Award,
  Calendar, Loader2, Eye, MousePointerClick
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';
import { getDbStatus } from '@/lib/db-status';
import { getDateKeyInTimeZone } from '@/lib/date-key.mjs';

export const dynamic = 'force-dynamic';

export default function AnalyticsPage() {
  const [analytics, setAnalytics] = useState({
    totalSales: 0,
    totalOrders: 0,
    averageTicket: 0,
    topProduct: null,
    salesByDay: [],
    totalVisits: 0,
    whatsappClicks: 0,
    conversion: 0,
      funnel: [],
  });
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  const loadAnalytics = useCallback(async () => {
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      
      if (!user) {
        router.push('/login');
        return;
      }

      // Obtener todos los pedidos completados
      // Si la tabla orders aÃºn no existe, las mÃ©tricas quedan en 0 (sin 404 en consola)
      const db = await getDbStatus();
      if (!db.ordersTable) {
        setLoading(false);
        return;
      }

      const { data: orders, error } = await supabase
        .from('orders')
        .select('*')
        .eq('store_id', user.id)
        .eq('status', 'completed')
        .order('created_at', { ascending: false });

      if (error) throw error;

                  // Cargar eventos de analytics (funnel + clics WhatsApp) si la tabla existe
      let totalVisits = 0;
      let whatsappClicks = 0;
      const funnelStages = {
        page_view: 0,
        add_to_cart: 0,
        checkout_start: 0,
        whatsapp_click: 0,
        purchase: 0,
      };
      if (db.analyticsTable) {
        try {
          const { data: events } = await supabase
            .from('analytics_events')
            .select('event')
            .eq('store_id', user.id);
          const ev = events || [];
          totalVisits = ev.filter((e) => e.event === 'page_view').length;
          whatsappClicks = ev.filter((e) => e.event === 'whatsapp_click').length;
          ev.forEach((e) => {
            if (e.event in funnelStages) funnelStages[e.event] += 1;
          });
        } catch {
          // si falla analytics no romper el resto
        }
      }
      // Etapas del funnel con label e icono para el dashboard
      const funnel = [
        { label: 'Visitas', event: 'page_view', count: funnelStages.page_view, icon: '👁️' },
        { label: 'Añadió al carrito', event: 'add_to_cart', count: funnelStages.add_to_cart, icon: '🛒' },
        { label: 'Inició checkout', event: 'checkout_start', count: funnelStages.checkout_start, icon: '💳' },
        { label: 'Clic WhatsApp', event: 'whatsapp_click', count: funnelStages.whatsapp_click, icon: '🔗' },
        { label: 'Pedidos', event: 'purchase', count: funnelStages.purchase, icon: '✅' },
      ];

      // Calcular mÃ©tricas
      const totalSales = orders?.reduce((sum, order) => sum + parseFloat(order.total_amount), 0) || 0;
      const totalOrders = orders?.length || 0;
      const averageTicket = totalOrders > 0 ? totalSales / totalOrders : 0;

      const conversion = totalVisits > 0 ? (totalOrders / totalVisits) * 100 : 0;
      // Producto mÃ¡s vendido
      const productCount = {};
      orders?.forEach(order => {
        order.items?.forEach(item => {
          productCount[item.name] = (productCount[item.name] || 0) + item.quantity;
        });
      });

      const topProduct = Object.entries(productCount).sort((a, b) => b[1] - a[1])[0];

      // Ventas por dÃ­a (Ãºltimos 7 dÃ­as)
      const last7Days = [];
      const today = new Date();
      for (let i = 6; i >= 0; i--) {
        const date = new Date(today);
        date.setDate(date.getDate() - i);
        const dateStr = getDateKeyInTimeZone(date);
        
        const daySales = orders?.filter(order => 
          getDateKeyInTimeZone(order.created_at) === dateStr
        ).reduce((sum, order) => sum + parseFloat(order.total_amount), 0) || 0;

        last7Days.push({
          date: dateStr,
          day: date.toLocaleDateString('es-DO', { weekday: 'short', day: 'numeric' }),
          sales: daySales,
        });
      }

                              setAnalytics({
        totalSales,
        totalOrders,
        averageTicket,
        topProduct: topProduct ? { name: topProduct[0], quantity: topProduct[1] } : null,
        salesByDay: last7Days,
        totalVisits,
        whatsappClicks,
        conversion,
        funnel,
      });
    } catch (error) {
      console.error('Error loading analytics:', error);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const maxSales = Math.max(0, ...analytics.salesByDay.map((day) => day.sales));

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-12 h-12 animate-spin text-primary" />
      </div>
    );
  }

  const metricCards = [
    { label: 'Ventas completadas', value: `$${analytics.totalSales.toFixed(2)}`, note: 'Ingresos registrados', icon: DollarSign, tone: 'emerald' },
    { label: 'Pedidos completados', value: analytics.totalOrders.toLocaleString('es-DO'), note: 'Pedidos con estado completado', icon: ShoppingBag, tone: 'slate' },
    { label: 'Ticket promedio', value: `$${analytics.averageTicket.toFixed(2)}`, note: 'Venta media por pedido', icon: TrendingUp, tone: 'olive' },
    { label: 'Producto destacado', value: analytics.topProduct?.name || 'Sin datos', note: analytics.topProduct ? `${analytics.topProduct.quantity} unidades vendidas` : 'Aún no hay ventas registradas', icon: Award, tone: 'sand' },
    { label: 'Visitas registradas', value: analytics.totalVisits.toLocaleString('es-DO'), note: 'Eventos de visita acumulados', icon: Eye, tone: 'slate' },
    { label: 'Clics en WhatsApp', value: analytics.whatsappClicks.toLocaleString('es-DO'), note: 'Interacciones acumuladas', icon: MousePointerClick, tone: 'olive' },
    { label: 'Conversión', value: `${analytics.conversion.toFixed(1)}%`, note: 'Pedidos completados / visitas', icon: TrendingUp, tone: 'emerald' },
  ];

  const toneClasses = {
    emerald: 'bg-[#edf4ee] text-[#315c3e] dark:bg-emerald-950/50 dark:text-emerald-300',
    slate: 'bg-[#f0f2ef] text-[#5f6e63] dark:bg-zinc-800 dark:text-zinc-300',
    olive: 'bg-[#f0f2e9] text-[#687344] dark:bg-[#303522] dark:text-[#c5d39a]',
    sand: 'bg-[#f5f0e8] text-[#8b6b3f] dark:bg-[#33291d] dark:text-[#e2c69d]',
  };

  return (
    <div className="min-h-screen bg-[#f4f6f3] text-[#18231e] dark:bg-[#0c1310] dark:text-[#edf4ef]">
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <header className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-400"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Rendimiento de tu tienda</p>
            <h1 className="text-3xl font-semibold tracking-[-0.04em] text-[#17231d] dark:text-white sm:text-[2.5rem]">Analíticas</h1>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-[#78857b] dark:text-zinc-400">Una lectura clara de tus ventas, actividad del catálogo y comportamiento de compra.</p>
          </div>
          <div className="inline-flex w-fit items-center gap-2 rounded-xl border border-[#e2e9e2] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#66756a] shadow-sm dark:border-zinc-800 dark:bg-[#141e19] dark:text-zinc-300"><Calendar className="h-4 w-4" /> Resumen de actividad</div>
        </header>

        <section aria-label="Indicadores principales" className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {metricCards.map((metric, index) => {
            const Icon = metric.icon;
            return (
              <motion.article key={metric.label} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index * 0.04, 0.24) }} className="min-w-0 rounded-2xl border border-[#e2e9e2] bg-white p-5 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19]">
                <div className="mb-5 flex items-start justify-between gap-3"><div className={`flex h-11 w-11 items-center justify-center rounded-xl ${toneClasses[metric.tone]}`}><Icon className="h-5 w-5" /></div><span className="rounded-full border border-[#e8eee7] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#89958b] dark:border-zinc-700 dark:text-zinc-500">Dato real</span></div>
                <p className="text-xs font-medium text-[#7a887e] dark:text-zinc-400">{metric.label}</p><p className="mt-1 truncate text-[1.65rem] font-semibold tracking-tight text-[#17231d] dark:text-white" title={String(metric.value)}>{metric.value}</p><p className="mt-1 text-[11px] text-[#96a097] dark:text-zinc-500">{metric.note}</p>
              </motion.article>
            );
          })}
        </section>

        <section className="mb-8 rounded-2xl border border-[#e2e9e2] bg-white p-5 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19] sm:p-7">
          <div className="mb-7 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><p className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">Actividad comercial</p><h2 className="text-xl font-semibold tracking-tight text-[#17231d] dark:text-white">Ventas de los últimos 7 días</h2><p className="mt-1 text-xs text-[#89958b] dark:text-zinc-500">Ingresos por día según pedidos completados.</p></div><div className="flex items-center gap-2 text-xs font-medium text-[#7a887e] dark:text-zinc-400"><span className="h-2 w-2 rounded-full bg-emerald-600" /> Ventas registradas</div></div>
          {analytics.salesByDay.length === 0 ? (
            <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-[#dce6dc] bg-[#fafcf9] text-sm text-[#879389] dark:border-zinc-700 dark:bg-zinc-900/40 dark:text-zinc-500">No hay datos suficientes para mostrar el gráfico.</div>
          ) : (
            <div className="grid h-64 grid-cols-7 items-end gap-2 sm:gap-4">
              {analytics.salesByDay.map((day, index) => {
                const heightPercentage = maxSales > 0 ? (day.sales / maxSales) * 100 : 0;
                return (
                  <div key={day.date} className="flex h-full min-w-0 flex-col items-center justify-end gap-3">
                    <span className="max-w-full truncate text-[10px] font-semibold text-[#718075] dark:text-zinc-400" title={`$${day.sales.toFixed(2)}`}>{day.sales > 0 ? `$${day.sales.toFixed(0)}` : '—'}</span>
                    <div className="flex h-44 w-full items-end justify-center rounded-xl bg-[#f4f7f3] p-1.5 dark:bg-zinc-900/70 sm:p-2"><motion.div initial={{ height: 0 }} animate={{ height: day.sales > 0 ? `${Math.max(heightPercentage, 4)}%` : '3px' }} transition={{ delay: index * 0.06, duration: 0.45 }} title={`${day.day}: $${day.sales.toFixed(2)}`} className="w-full max-w-12 rounded-lg bg-[#477454] dark:bg-emerald-500" /></div>
                    <span className="text-center text-[10px] font-semibold capitalize text-[#7a887e] dark:text-zinc-400">{day.day}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="mb-8 rounded-2xl border border-[#e2e9e2] bg-white p-5 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19] sm:p-7">
          <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">Recorrido de compra</p><h2 className="text-xl font-semibold tracking-tight text-[#17231d] dark:text-white">Funnel de conversión</h2><p className="mt-1 text-xs text-[#89958b] dark:text-zinc-500">Eventos registrados en cada etapa del recorrido.</p></div><div className="rounded-xl bg-[#f2f6f1] px-3.5 py-2 text-xs font-semibold text-[#42634a] dark:bg-emerald-950/40 dark:text-emerald-300">Conversión: {analytics.conversion.toFixed(1)}%</div></div>
          {analytics.funnel?.length > 0 && analytics.funnel.some((stage) => stage.count > 0) ? (() => {
            const maxFunnel = Math.max(1, ...analytics.funnel.map((stage) => stage.count));
            return (
              <div className="space-y-5">
                {analytics.funnel.map((stage, index) => {
                  const widthPct = (stage.count / maxFunnel) * 100;
                  const previousCount = index > 0 ? analytics.funnel[index - 1].count : stage.count;
                  const stageRate = index > 0 && previousCount > 0 ? (stage.count / previousCount) * 100 : null;
                  return (
                    <div key={stage.event}>
                      <div className="mb-2 flex items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f1f4ef] text-base dark:bg-zinc-800">{stage.icon}</span><div className="min-w-0"><p className="truncate text-sm font-semibold text-[#26342a] dark:text-zinc-100">{stage.label}</p><p className="text-[10px] text-[#96a097] dark:text-zinc-500">Etapa {index + 1}</p></div></div><div className="shrink-0 text-right"><p className="text-sm font-bold tabular-nums text-[#26342a] dark:text-white">{stage.count.toLocaleString('es-DO')}</p>{stageRate !== null && <p className="text-[10px] text-[#89958b]">{stageRate.toFixed(1)}% del paso anterior</p>}</div></div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-[#edf1ec] dark:bg-zinc-800"><motion.div initial={{ width: 0 }} animate={{ width: `${widthPct}%` }} transition={{ delay: index * 0.07, duration: 0.45 }} className="h-full rounded-full bg-[#477454] dark:bg-emerald-500" /></div>
                    </div>
                  );
                })}
              </div>
            );
          })() : (
            <div className="rounded-xl border border-dashed border-[#dce6dc] bg-[#fafcf9] px-5 py-10 text-center dark:border-zinc-700 dark:bg-zinc-900/40"><MousePointerClick className="mx-auto mb-3 h-6 w-6 text-[#9aa79c]" /><p className="text-sm font-semibold text-[#536157] dark:text-zinc-300">Todavía no hay actividad suficiente</p><p className="mt-1 text-xs text-[#89958b] dark:text-zinc-500">Cuando los visitantes interactúen con tu catálogo, verás aquí cada etapa.</p></div>
          )}
        </section>

        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <article className="rounded-2xl border border-[#e2e9e2] bg-white p-5 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19] sm:p-7">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">Resumen</p><h2 className="mb-5 text-xl font-semibold tracking-tight text-[#17231d] dark:text-white">Rendimiento general</h2>
            <dl className="space-y-0">{[['Ventas completadas', `$${analytics.totalSales.toFixed(2)}`], ['Pedidos completados', analytics.totalOrders.toLocaleString('es-DO')], ['Ticket promedio', `$${analytics.averageTicket.toFixed(2)}`], ['Producto más vendido', analytics.topProduct?.name || 'Sin datos'], ['Visitas registradas', analytics.totalVisits.toLocaleString('es-DO')], ['Clics en WhatsApp', analytics.whatsappClicks.toLocaleString('es-DO')]].map(([label, value]) => <div key={label} className="flex items-start justify-between gap-4 border-b border-[#edf1ec] py-3 last:border-0 dark:border-zinc-800"><dt className="text-sm text-[#7a887e] dark:text-zinc-400">{label}</dt><dd className="max-w-[58%] text-right text-sm font-semibold text-[#26342a] dark:text-zinc-100">{value}</dd></div>)}</dl>
          </article>
          <article className="rounded-2xl border border-[#e2e9e2] bg-white p-5 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19] sm:p-7">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">Lectura de resultados</p><h2 className="mb-5 text-xl font-semibold tracking-tight text-[#17231d] dark:text-white">Puntos a observar</h2>
            <div className="space-y-3">
              <div className="rounded-xl border border-[#e6eee6] bg-[#f7faf6] p-4 dark:border-zinc-800 dark:bg-zinc-900/60"><div className="mb-2 flex items-center gap-2"><Award className="h-4 w-4 text-[#75834d]" /><p className="text-sm font-semibold">Producto con más unidades</p></div><p className="text-sm text-[#69776d] dark:text-zinc-400">{analytics.topProduct ? `${analytics.topProduct.name} · ${analytics.topProduct.quantity} unidades` : 'Aún no hay suficientes ventas para identificar un producto destacado.'}</p></div>
              <div className="rounded-xl border border-[#e6eee6] bg-[#f7faf6] p-4 dark:border-zinc-800 dark:bg-zinc-900/60"><div className="mb-2 flex items-center gap-2"><Eye className="h-4 w-4 text-[#75834d]" /><p className="text-sm font-semibold">Actividad del catálogo</p></div><p className="text-sm text-[#69776d] dark:text-zinc-400">{analytics.totalVisits > 0 ? `${analytics.totalVisits.toLocaleString('es-DO')} visitas registradas y ${analytics.whatsappClicks.toLocaleString('es-DO')} clics en WhatsApp.` : 'Todavía no se han registrado visitas en las métricas disponibles.'}</p></div>
              <div className="rounded-xl border border-[#e6eee6] bg-[#f7faf6] p-4 dark:border-zinc-800 dark:bg-zinc-900/60"><div className="mb-2 flex items-center gap-2"><TrendingUp className="h-4 w-4 text-[#75834d]" /><p className="text-sm font-semibold">Conversión registrada</p></div><p className="text-sm text-[#69776d] dark:text-zinc-400">{analytics.totalVisits > 0 ? `${analytics.conversion.toFixed(1)}% de las visitas se reflejan como pedidos completados.` : 'La conversión estará disponible cuando existan visitas registradas.'}</p></div>
            </div>
          </article>
        </section>
      </main>
    </div>
  );
}
