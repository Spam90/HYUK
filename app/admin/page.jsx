'use client';

import { motion } from 'framer-motion';
import {
  ArrowRight, ArrowUpRight, Calendar, Check, Copy, ExternalLink,
  Eye, MousePointer, Package, Palette, QrCode,
  ShoppingBag, Sparkles, Store, TrendingUp,
} from 'lucide-react';
import { useState, useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import PlanUpgradeCard from '@/components/admin/PlanUpgradeCard';
import { getDbStatus } from '@/lib/db-status';

export default function AdminDashboard() {
  const [stats, setStats] = useState({
    visits: 0,
    whatsappClicks: 0,
    activeProducts: 0,
    categories: 0,
    pendingOrders: 0,
  });
  const [storeUrl, setStoreUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
    const [isStoreOpen, setIsStoreOpen] = useState(true);
  const [togglingOpen, setTogglingOpen] = useState(false);
  const [planType, setPlanType] = useState('free');
  const [trialEndsAt, setTrialEndsAt] = useState(null);
  const [subscriptionStatus, setSubscriptionStatus] = useState('inactive');
  const [hasStripeCustomer, setHasStripeCustomer] = useState(false);

  useEffect(() => {
    loadDashboardData();
  }, []);

  const loadDashboardData = async () => {
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      
      if (!user) return;

      // Get store URL (solo columnas que existen: evita 400 de plan_type/is_open)
      const db = await getDbStatus();
      // Campos de billing (existen desde migración 08 / enterprise features).
      const profileCols = [
        'slug',
        ...(db.isOpen ? ['is_open'] : []),
        ...(db.planColumn ? [db.planColumn] : []),
        ...(db.trialEnds ? ['trial_ends_at'] : []),
        'subscription_status',
        'stripe_customer_id',
      ].join(', ');
      // Si alguna columna vieja no existe en esta BD, reintentar sin ellas.
      let profile = null;
      let profileErr = null;
      try {
        const res = await supabase.from('profiles').select(profileCols).eq('id', user.id).maybeSingle();
        profile = res.data;
        profileErr = res.error;
      } catch {}
      if (profileErr) {
        const baseCols = ['slug', ...(db.isOpen ? ['is_open'] : []), ...(db.planColumn ? [db.planColumn] : []), ...(db.trialEnds ? ['trial_ends_at'] : [])].join(', ');
        try {
          const res = await supabase.from('profiles').select(baseCols).eq('id', user.id).maybeSingle();
          profile = res.data;
        } catch {}
      }

      if (profile?.slug) {
        setStoreUrl(`${profile.slug}.hyuk.app`);
      }
      setIsStoreOpen(profile?.is_open !== false);
      setTrialEndsAt(profile?.trial_ends_at || null);
      setSubscriptionStatus(String(profile?.subscription_status || 'inactive').toLowerCase());
      setHasStripeCustomer(Boolean(profile?.stripe_customer_id));
      // Normalizar SIEMPRE a minúscula: la BD tuvo valores legacy como "Pro"
      // (capitalizado) que no coinciden con las claves de PLAN_LIMITS/PLAN_NAME
      // y hacían que la UI tratara una cuenta Pro como Free.
      setPlanType(
        String(
          (db.planColumn && profile?.[db.planColumn]) ||
          profile?.plan_type ||
          profile?.plan ||
          'free'
        ).toLowerCase()
      );

      // Stats vía /api/store-data (service_role server-side) — evita las
      // políticas RLS rotas (request.store_slug) del rol autenticado.
      const statsRes = await fetch('/api/store-data?type=stats')
        .then((r) => r.json())
        .catch(() => ({}));
      const s = statsRes.data || {};

      setStats({
        // KPIs reales: visitas y clics WhatsApp vienen de analytics_events
        // (endpoint /api/store-data?type=stats). "Pedidos" ya no se usa como
        // visitas; pendingOrders/orders conservan su significado propio.
        visits: s.pageViews || 0,
        whatsappClicks: s.whatsappClicks || 0,
        activeProducts: s.products || 0,
        categories: s.categories || 0,
        pendingOrders: s.pendingOrders || 0,
      });
    } catch (error) {
      console.error('Error loading dashboard:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.href = '/';
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(`https://${storeUrl}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const toggleStoreOpen = async () => {
    setTogglingOpen(true);
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const next = !isStoreOpen;
      const { error } = await supabase
        .from('profiles')
        .update({ is_open: next })
        .eq('id', user.id);
      if (error) throw error;
      setIsStoreOpen(next);
    } catch (e) {
      console.error('Error actualizando estado de la tienda:', e);
      alert('No se pudo actualizar el estado de la tienda. Intenta de nuevo.');
    } finally {
      setTogglingOpen(false);
    }
  };

  const kpiCards = [
    {
      label: 'Visitas de Hoy',
      value: stats.visits,
      icon: Eye,
      color: 'bg-blue-500',
      bgColor: 'bg-blue-50 dark:bg-blue-900/20',
      textColor: 'text-blue-600 dark:text-blue-400',
      trend: null,
    },
    {
      label: 'Clics a WhatsApp',
      value: stats.whatsappClicks,
      icon: MousePointer,
      color: 'bg-green-500',
      bgColor: 'bg-green-50 dark:bg-green-900/20',
      textColor: 'text-green-600 dark:text-green-400',
      trend: null,
    },
    {
      label: 'Productos Activos',
      value: stats.activeProducts,
      icon: Package,
      color: 'bg-purple-500',
      bgColor: 'bg-purple-50 dark:bg-purple-900/20',
      textColor: 'text-purple-600 dark:text-purple-400',
      trend: null,
    },
    {
      label: 'Categorías',
      value: stats.categories,
      icon: ShoppingBag,
      color: 'bg-orange-500',
      bgColor: 'bg-orange-50 dark:bg-orange-900/20',
      textColor: 'text-orange-600 dark:text-orange-400',
      trend: null,
    },
  ];

  if (loading) {
    return (
      <main className="min-h-screen bg-[#f4f6f3] px-4 py-10 dark:bg-[#0c1310]">
        <div className="mx-auto max-w-7xl animate-pulse space-y-6">
          <div className="h-8 w-52 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-56 rounded-[28px] bg-zinc-200 dark:bg-zinc-800" />
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[1, 2, 3, 4].map((item) => <div key={item} className="h-32 rounded-2xl bg-zinc-200 dark:bg-zinc-800" />)}
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="h-72 rounded-2xl bg-zinc-200 dark:bg-zinc-800 lg:col-span-2" />
            <div className="h-72 rounded-2xl bg-zinc-200 dark:bg-zinc-800" />
          </div>
        </div>
      </main>
    );
  }

  const storeHref = storeUrl
    ? (typeof window !== 'undefined' && window.location.hostname.includes('localhost')
      ? '/' + storeUrl.replace('.hyuk.app', '')
      : 'https://' + storeUrl)
    : '/admin/settings';

  const shortcuts = [
    { href: '/admin/products', title: 'Productos', description: 'Añade artículos, precios y fotografías.', icon: Package, action: 'Administrar catálogo', tone: 'green' },
    { href: '/admin/customize', title: 'Diseño de tienda', description: 'Ajusta la identidad visual de tu escaparate.', icon: Palette, action: 'Editar apariencia', tone: 'violet' },
    { href: '/admin/ai-importer', title: 'Importar con IA', description: 'Convierte tu menú o lista en productos.', icon: Sparkles, action: 'Abrir importador', tone: 'amber' },
    { href: '/admin/qr-generator', title: 'Código QR', description: 'Lleva a tus clientes directamente a tu tienda.', icon: QrCode, action: 'Crear código QR', tone: 'blue' },
  ];

  const toneStyles = {
    blue: 'bg-sky-50 text-sky-700 ring-sky-100 dark:bg-sky-400/10 dark:text-sky-300 dark:ring-sky-400/10',
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-100 dark:bg-emerald-400/10 dark:text-emerald-300 dark:ring-emerald-400/10',
    violet: 'bg-violet-50 text-violet-700 ring-violet-100 dark:bg-violet-400/10 dark:text-violet-300 dark:ring-violet-400/10',
    amber: 'bg-amber-50 text-amber-700 ring-amber-100 dark:bg-amber-400/10 dark:text-amber-300 dark:ring-amber-400/10',
  };

  const kpiTones = ['blue', 'green', 'violet', 'amber'];
  const kpiDetails = [
    'Personas que llegaron a tu catálogo',
    'Interés directo en tus productos',
    'Disponibles en tu catálogo',
    'Secciones para organizar tu oferta',
  ];

  return (
    <main className="min-h-screen bg-[#f4f6f3] text-[#18231e] dark:bg-[#0c1310] dark:text-[#edf4ef]">
      <div className="mx-auto max-w-[1440px] px-4 pb-12 pt-7 sm:px-6 lg:px-10 lg:pt-10">
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"
        >
          <div>
            <div className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Centro de operaciones
            </div>
            <h1 className="text-3xl font-semibold tracking-[-0.04em] text-[#17231d] dark:text-white sm:text-[2.5rem]">
              Resumen general
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-[#68766e] dark:text-zinc-400">
              Una vista clara de tu tienda, su actividad y las herramientas para seguir creciendo.
            </p>
          </div>
          <div className="flex items-center gap-2 self-start rounded-xl border border-[#e2e8e2] bg-white px-3.5 py-2.5 text-xs font-medium text-[#68766e] shadow-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 sm:self-auto">
            <Calendar className="h-4 w-4" />
            Panel de administración
          </div>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.05 }}
          className="relative mb-7 overflow-hidden rounded-[28px] bg-[#17251e] text-white shadow-[0_24px_70px_-36px_rgba(18,42,29,0.7)]"
        >
          <div className="pointer-events-none absolute -right-20 -top-32 h-96 w-96 rounded-full border border-white/[0.06]" />
          <div className="pointer-events-none absolute -right-4 -top-16 h-72 w-72 rounded-full border border-white/[0.07]" />
          <div className="pointer-events-none absolute bottom-0 right-[18%] h-48 w-48 rounded-full bg-emerald-400/[0.08] blur-3xl" />
          <div className="relative grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.3fr_0.7fr] lg:items-center lg:p-10">
            <div className="max-w-2xl">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.07] px-3 py-1.5 text-[11px] font-semibold tracking-wide text-emerald-100">
                <span className={'h-2 w-2 rounded-full ' + (isStoreOpen ? 'bg-emerald-400' : 'bg-amber-400')} />
                {isStoreOpen ? 'TU TIENDA ESTÁ ABIERTA' : 'TU TIENDA ESTÁ CERRADA'}
              </div>
              <h2 className="max-w-xl text-[1.8rem] font-semibold leading-[1.12] tracking-[-0.04em] sm:text-4xl">
                {isStoreOpen ? 'Tu negocio, listo para recibir clientes.' : 'Tu tienda está en pausa por ahora.'}
              </h2>
              <p className="mt-4 max-w-lg text-sm leading-6 text-[#b7c6bc] sm:text-[15px]">
                {isStoreOpen
                  ? 'Tu catálogo está disponible. Comparte el enlace para que tus clientes descubran tus productos y contacten contigo.'
                  : 'Activa tu tienda cuando estés listo para volver a recibir visitas y pedidos.'}
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                {storeUrl && (
                  <a href={storeHref} target={storeHref.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-[#e5f2e9] px-4 py-3 text-sm font-semibold text-[#183c28] transition hover:bg-white">
                    Ver mi tienda <ArrowUpRight className="h-4 w-4" />
                  </a>
                )}
                <button onClick={copyToClipboard} disabled={!storeUrl} className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.07] px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/[0.13] disabled:cursor-not-allowed disabled:opacity-40">
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied ? 'Enlace copiado' : 'Copiar enlace'}
                </button>
              </div>
            </div>

            <div className="relative rounded-2xl border border-white/10 bg-white/[0.06] p-5 backdrop-blur-sm sm:p-6">
              <div className="mb-5 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#a9b9ae]">Resumen de publicación</span>
                <Store className="h-5 w-5 text-emerald-200" />
              </div>
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-300/15 text-emerald-100">
                  <Store className="h-6 w-6" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Tu escaparate digital</p>
                  <p className="mt-1 truncate text-xs text-[#a9b9ae]">{storeUrl || 'Configura el enlace de tu tienda'}</p>
                </div>
              </div>
              <div className="my-5 h-px bg-white/10" />
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#a9b9ae]">Disponibilidad</span>
                <span className={'font-semibold ' + (isStoreOpen ? 'text-emerald-200' : 'text-amber-200')}>
                  {isStoreOpen ? 'Visible para clientes' : 'Temporalmente cerrada'}
                </span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div className={'h-full rounded-full transition-all ' + (isStoreOpen ? 'w-full bg-emerald-300' : 'w-1/3 bg-amber-300')} />
              </div>
              <p className="mt-3 text-[11px] leading-5 text-[#9eafa3]">
                {isStoreOpen ? 'El enlace puede compartirse en redes, mensajes y material impreso.' : 'Puedes volver a abrirla desde este panel.'}
              </p>
            </div>
          </div>
        </motion.section>

        <section aria-label="Indicadores de la tienda" className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {kpiCards.map((kpi, index) => {
            const Icon = kpi.icon;
            const tone = kpiTones[index];
            return (
              <motion.article key={kpi.label} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: 0.08 + index * 0.05 }} className="group rounded-2xl border border-[#e4e9e3] bg-white p-5 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] transition duration-200 hover:-translate-y-0.5 hover:border-[#cbd8ce] hover:shadow-md dark:border-zinc-800 dark:bg-[#141e19] dark:hover:border-zinc-700">
                <div className="mb-5 flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#758178] dark:text-zinc-400">{kpi.label}</span>
                  <span className={'flex h-10 w-10 items-center justify-center rounded-xl ring-1 ' + toneStyles[tone]}>
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                </div>
                <p className="text-[2rem] font-semibold leading-none tracking-[-0.05em] text-[#17231d] dark:text-white">{Number(kpi.value || 0).toLocaleString('es-DO')}</p>
                <p className="mt-2 text-xs leading-5 text-[#849087] dark:text-zinc-500">{kpiDetails[index]}</p>
              </motion.article>
            );
          })}
        </section>

        <div className="grid items-start gap-5 xl:grid-cols-[1.35fr_0.85fr]">
          <div className="space-y-5">
            <section className="rounded-[24px] border border-[#e3e9e2] bg-white p-5 shadow-[0_4px_20px_-16px_rgba(20,40,28,0.25)] dark:border-zinc-800 dark:bg-[#141e19] sm:p-7">
              <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">Operaciones</p>
                  <h3 className="mt-2 text-xl font-semibold tracking-tight text-[#1a2820] dark:text-white">Control de tu tienda</h3>
                  <p className="mt-1 text-sm text-[#849087] dark:text-zinc-400">Gestiona la disponibilidad y mantén tus pedidos al día.</p>
                </div>
                <span className="rounded-lg bg-[#f2f5f1] px-3 py-1.5 text-[11px] font-semibold text-[#69766d] dark:bg-zinc-800 dark:text-zinc-300">CONTROL DE DISPONIBILIDAD</span>
              </div>

              <div className="flex flex-col gap-5 rounded-2xl border border-[#e8ede7] bg-[#f8faf7] p-4 dark:border-zinc-800 dark:bg-[#101813] sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div className="flex items-center gap-3">
                  <div className={'flex h-11 w-11 items-center justify-center rounded-xl ' + (isStoreOpen ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-400/10 dark:text-amber-300')}>
                    <Store className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[#243229] dark:text-zinc-100">Disponibilidad de la tienda</p>
                    <p className="mt-1 text-xs text-[#7d8980] dark:text-zinc-500">{isStoreOpen ? 'Los clientes pueden acceder a tu catálogo.' : 'El checkout está bloqueado mientras esté cerrada.'}</p>
                  </div>
                </div>
                <button onClick={toggleStoreOpen} disabled={togglingOpen} aria-pressed={isStoreOpen} className={'inline-flex min-w-36 items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-bold transition disabled:cursor-wait disabled:opacity-60 ' + (isStoreOpen ? 'bg-[#e8f4eb] text-[#27613b] hover:bg-[#dcefe1] dark:bg-emerald-400/10 dark:text-emerald-300 dark:hover:bg-emerald-400/15' : 'bg-[#fff1d8] text-[#865817] hover:bg-[#ffe9c3] dark:bg-amber-400/10 dark:text-amber-300 dark:hover:bg-amber-400/15')}>
                  <span className={'h-2 w-2 rounded-full ' + (isStoreOpen ? 'bg-emerald-500' : 'bg-amber-500')} />
                  {togglingOpen ? 'Actualizando…' : isStoreOpen ? 'Tienda abierta' : 'Tienda cerrada'}
                </button>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <a href="/admin/orders" className="group flex items-center justify-between rounded-2xl border border-[#e8ede7] p-4 transition hover:border-[#cbd8ce] hover:bg-[#fafcf9] dark:border-zinc-800 dark:hover:bg-zinc-900/60">
                  <div>
                    <p className="text-xs font-semibold text-[#718076] dark:text-zinc-400">Pedidos pendientes</p>
                    <p className="mt-1 text-2xl font-semibold tracking-tight text-[#1b2921] dark:text-white">{stats.pendingOrders.toLocaleString('es-DO')}</p>
                    <p className="mt-1 text-[11px] text-[#8a968d] dark:text-zinc-500">Revisa y actualiza su estado</p>
                  </div>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f0f4ef] text-[#637369] transition group-hover:bg-emerald-100 group-hover:text-emerald-800 dark:bg-zinc-800 dark:text-zinc-300 dark:group-hover:bg-emerald-400/10 dark:group-hover:text-emerald-300"><ArrowUpRight className="h-4 w-4" /></span>
                </a>
                <a href="/admin/analytics" className="group flex items-center justify-between rounded-2xl border border-[#e8ede7] p-4 transition hover:border-[#cbd8ce] hover:bg-[#fafcf9] dark:border-zinc-800 dark:hover:bg-zinc-900/60">
                  <div>
                    <p className="text-xs font-semibold text-[#718076] dark:text-zinc-400">Rendimiento</p>
                    <p className="mt-1 text-sm font-semibold text-[#1b2921] dark:text-white">Analiza tu actividad</p>
                    <p className="mt-1 text-[11px] text-[#8a968d] dark:text-zinc-500">Visitas y conversiones a WhatsApp</p>
                  </div>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f0f4ef] text-[#637369] transition group-hover:bg-emerald-100 group-hover:text-emerald-800 dark:bg-zinc-800 dark:text-zinc-300 dark:group-hover:bg-emerald-400/10 dark:group-hover:text-emerald-300"><TrendingUp className="h-4 w-4" /></span>
                </a>
              </div>
            </section>

            {stats.visits === 0 && stats.activeProducts === 0 && (
              <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="overflow-hidden rounded-[24px] border border-[#e3e9e2] bg-white p-5 dark:border-zinc-800 dark:bg-[#141e19] sm:p-7">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#e9f4ec] text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-300"><Sparkles className="h-6 w-6" /></div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">Primeros pasos</p>
                    <h3 className="mt-1 text-xl font-semibold tracking-tight text-[#1b2921] dark:text-white">Dale vida a tu catálogo</h3>
                    <p className="mt-1 max-w-2xl text-sm leading-6 text-[#7d8980] dark:text-zinc-400">Añade tus productos, define la apariencia y comparte tu enlace. No necesitas conocimientos técnicos para ponerlo en marcha.</p>
                  </div>
                </div>
                <div className="mt-6 grid gap-3 md:grid-cols-3">
                  {[
                    { number: '01', title: 'Publica productos', detail: 'Fotos, precios y descripciones.', href: '/admin/products' },
                    { number: '02', title: 'Define tu identidad', detail: 'Colores, tipografía y presentación.', href: '/admin/customize' },
                    { number: '03', title: 'Llega a tus clientes', detail: 'Comparte el enlace o crea un QR.', href: '/admin/qr-generator' },
                  ].map((step) => (
                    <a key={step.number} href={step.href} className="group rounded-xl border border-[#e8ede7] p-4 transition hover:border-emerald-300 hover:bg-[#f8fbf8] dark:border-zinc-800 dark:hover:border-emerald-900 dark:hover:bg-zinc-900/60">
                      <span className="text-[10px] font-bold tracking-[0.16em] text-emerald-700 dark:text-emerald-400">{step.number}</span>
                      <p className="mt-2 text-sm font-semibold text-[#243229] dark:text-zinc-100">{step.title}</p>
                      <p className="mt-1 text-xs leading-5 text-[#849087] dark:text-zinc-500">{step.detail}</p>
                      <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 transition group-hover:gap-2 dark:text-emerald-400">Comenzar <ArrowRight className="h-3.5 w-3.5" /></span>
                    </a>
                  ))}
                </div>
              </motion.section>
            )}
          </div>

          <aside className="space-y-5">
            <section className="rounded-[24px] border border-[#e3e9e2] bg-white p-5 shadow-[0_4px_20px_-16px_rgba(20,40,28,0.25)] dark:border-zinc-800 dark:bg-[#141e19] sm:p-6">
              <div className="mb-5">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">Herramientas</p>
                <h3 className="mt-2 text-xl font-semibold tracking-tight text-[#1a2820] dark:text-white">Accesos directos</h3>
                <p className="mt-1 text-sm text-[#849087] dark:text-zinc-400">Lo que necesitas, sin perder tiempo.</p>
              </div>
              <div className="space-y-1">
                {shortcuts.map((item) => {
                  const Icon = item.icon;
                  return (
                    <a key={item.href} href={item.href} className="group -mx-2 flex items-center gap-3 rounded-xl p-3 transition hover:bg-[#f5f8f4] dark:hover:bg-zinc-900/70">
                      <span className={'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ' + toneStyles[item.tone]}><Icon className="h-[18px] w-[18px]" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-[#26352b] dark:text-zinc-100">{item.title}</span>
                        <span className="mt-0.5 block text-[11px] leading-4 text-[#849087] dark:text-zinc-500">{item.description}</span>
                      </span>
                      <ArrowUpRight className="h-4 w-4 shrink-0 text-[#a1aca4] transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-emerald-700 dark:group-hover:text-emerald-400" />
                    </a>
                  );
                })}
              </div>
            </section>

            <section className="rounded-[24px] border border-[#e3e9e2] bg-[#eaf2eb] p-5 dark:border-zinc-800 dark:bg-[#18251d] sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#5d7864] dark:text-emerald-400">Presencia física</p>
                  <h3 className="mt-2 text-lg font-semibold tracking-tight text-[#1b3021] dark:text-white">Tu tienda también en papel</h3>
                </div>
                <QrCode className="h-6 w-6 text-[#55755d] dark:text-emerald-300" />
              </div>
              <p className="mt-2 text-xs leading-5 text-[#6f8273] dark:text-zinc-400">Genera un código QR para mostradores, empaques, tarjetas o cualquier punto de contacto.</p>
              <a href="/admin/qr-generator" className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#203d2a] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#2d5239] dark:bg-emerald-300 dark:text-[#102016] dark:hover:bg-emerald-200">Crear código QR <ArrowRight className="h-3.5 w-3.5" /></a>
            </section>
          </aside>
        </div>

        <div className="mt-6">
          <PlanUpgradeCard plan={planType} trialEndsAt={trialEndsAt} subscriptionStatus={subscriptionStatus} hasStripeCustomer={hasStripeCustomer} />
        </div>

        <footer className="mt-10 flex flex-col gap-2 border-t border-[#e1e7e0] pt-5 text-[11px] text-[#96a198] dark:border-zinc-800 dark:text-zinc-600 sm:flex-row sm:items-center sm:justify-between">
          <span>HYUK · Espacio de administración</span>
          <a href="/admin/settings" className="inline-flex items-center gap-1 font-medium transition hover:text-emerald-700 dark:hover:text-emerald-400">Configuración de la cuenta <ExternalLink className="h-3 w-3" /></a>
        </footer>
      </div>
    </main>
  );
}
