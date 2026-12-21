'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Package, Clock, CheckCircle, XCircle, ChefHat, Eye, 
  Truck, MessageCircle, User, MapPin, CreditCard,
  ArrowRight, RefreshCw, Printer, Volume2, VolumeX, BellRing
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { openPrintTicket } from '@/lib/print/thermal-ticket';
import { getDbStatus } from '@/lib/db-status';
import { translateOrderError } from '@/lib/orders';

export const dynamic = 'force-dynamic';

const KANBAN_STYLES = {
  yellow: { header: 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200', icon: 'text-yellow-600', title: 'text-yellow-900 dark:text-yellow-100', count: 'bg-yellow-200 dark:bg-yellow-800 text-yellow-900 dark:text-yellow-100' },
  emerald: { header: 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200', icon: 'text-emerald-600', title: 'text-emerald-900 dark:text-emerald-100', count: 'bg-emerald-200 dark:bg-emerald-800 text-emerald-900 dark:text-emerald-100' },
  blue: { header: 'bg-blue-50 dark:bg-blue-900/20 border-blue-200', icon: 'text-blue-600', title: 'text-blue-900 dark:text-blue-100', count: 'bg-blue-200 dark:bg-blue-800 text-blue-900 dark:text-blue-100' },
  purple: { header: 'bg-purple-50 dark:bg-purple-900/20 border-purple-200', icon: 'text-purple-600', title: 'text-purple-900 dark:text-purple-100', count: 'bg-purple-200 dark:bg-purple-800 text-purple-900 dark:text-purple-100' },
  green: { header: 'bg-green-50 dark:bg-green-900/20 border-green-200', icon: 'text-green-600', title: 'text-green-900 dark:text-green-100', count: 'bg-green-200 dark:bg-green-800 text-green-900 dark:text-green-100' },
  red: { header: 'bg-red-50 dark:bg-red-900/20 border-red-200', icon: 'text-red-600', title: 'text-red-900 dark:text-red-100', count: 'bg-red-200 dark:bg-red-800 text-red-900 dark:text-red-100' },
};

export default function OrdersPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [viewMode, setViewMode] = useState('kanban'); // 'kanban' | 'list'
  const [storeProfile, setStoreProfile] = useState(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [newOrderToast, setNewOrderToast] = useState(null);
  const [updatingId, setUpdatingId] = useState(null); // Prompt 14: bloqueo doble submit
  const router = useRouter();

  // Referencias para detección de pedidos nuevos
  const knownOrderIdsRef = useRef(new Set());
  const isInitialLoadRef = useRef(true);
  const titleTimeoutRef = useRef(null);
  const toastTimeoutRef = useRef(null);
  const loadInFlightRef = useRef(false);
  const profileLoadedRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);

  // Lazy load Supabase client
  const [supabase, setSupabase] = useState(null);

  useEffect(() => {
    import('@/lib/supabase/client').then(({ createClient }) => {
      setSupabase(createClient());
    });
  }, []);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  // Reproducir sonido de nuevo pedido (Web Audio API - sin assets)
  const playNewOrderSound = () => {
    if (!soundEnabledRef.current) return;
    try {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioContextCtor();
      const playNote = (freq, start, duration) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + start);
        gain.gain.exponentialRampToValueAtTime(0.6, ctx.currentTime + start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + start);
        osc.stop(ctx.currentTime + start + duration + 0.05);
      };
      // Melodía distintiva: ding-ding-ding!
      playNote(988, 0, 0.25);    // B5
      playNote(1319, 0.2, 0.25); // E6
      playNote(1568, 0.4, 0.4);  // G6
      setTimeout(() => ctx.close(), 1500);
    } catch (error) {
      console.warn('No se pudo reproducir el sonido:', error);
    }
  };

  // Parpadeo del título de la pestaña
  const flashTitle = () => {
    const original = document.title;
    let flashCount = 0;
    if (titleTimeoutRef.current) clearInterval(titleTimeoutRef.current);
    titleTimeoutRef.current = setInterval(() => {
      document.title = flashCount % 2 === 0 ? '🔔 ¡Nuevo pedido!' : original;
      flashCount++;
      if (flashCount > 6) {
        clearInterval(titleTimeoutRef.current);
        document.title = original;
      }
    }, 800);
  };

  const loadOrders = useCallback(async () => {
    if (!supabase || loadInFlightRef.current) return;
    loadInFlightRef.current = true;

    try {
      // Si la tabla orders aún no existe, NO consultamos nada (evita 404 en cada poll).
      const db = await getDbStatus();
      if (!db.ordersTable) {
        setLoading(false);
        return;
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.push('/login');
        return;
      }

      // Cargar perfil de tienda para tickets (select('*') = solo columnas existentes)
      if (!profileLoadedRef.current) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle();
        if (profile) setStoreProfile(profile);
        profileLoadedRef.current = true;
      }

      // Prompt 14: listado vía API server-side (auth + tenant derivado de la sesión).
      // El `store_id` se resuelve del usuario autenticado en el servidor; el
      // cliente nunca lo envía. RLS sigue siendo la barrera final.
      const res = await fetch('/api/orders', { cache: 'no-store' });
      if (res.status === 401) {
        router.push('/login');
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      const incoming = Array.isArray(payload?.orders) ? payload.orders : [];

      // Detectar pedidos nuevos en estado pendiente
      if (!isInitialLoadRef.current && knownOrderIdsRef.current.size > 0) {
        const newPending = incoming.filter(o =>
          o.status === 'pending' && !knownOrderIdsRef.current.has(o.id)
        );
        if (newPending.length > 0) {
          setNewOrderToast(newPending[0]);
          if (soundEnabledRef.current) playNewOrderSound();
          flashTitle();
          if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
          toastTimeoutRef.current = setTimeout(() => setNewOrderToast(null), 10000);
        }
      }

      // Actualizar set de IDs conocidos
      incoming.forEach(o => knownOrderIdsRef.current.add(o.id));
      isInitialLoadRef.current = false;

      setOrders(incoming);
    } catch (error) {
      console.error('Error loading orders:', error);
    } finally {
      setLoading(false);
      loadInFlightRef.current = false;
    }
  }, [supabase, router]);

  useEffect(() => {
    if (!supabase) return;
    loadOrders();
    const interval = setInterval(loadOrders, 12000);
    return () => {
      clearInterval(interval);
      if (titleTimeoutRef.current) clearInterval(titleTimeoutRef.current);
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    };
  }, [supabase, loadOrders]);

  const updateOrderStatus = async (orderId, newStatus) => {
    if (!supabase || updatingId) return; // Prompt 14: double-submit guard

    try {
      setUpdatingId(orderId);
      // Prompt 14: transición vía API server-side → RPC set_order_status
      // (valida ownership + máquina de estados + inventario en UNA transacción).
      const res = await fetch(`/api/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
        cache: 'no-store',
      });

      const payload = await res.json().catch(() => ({}));

      if (res.status === 401) {
        router.push('/login');
        return;
      }

      if (!res.ok || !payload?.ok) {
        alert(`No se pudo actualizar el pedido: ${translateOrderError(payload?.error)}`);
        return;
      }

      // Recargar pedidos tras éxito
      loadOrders();
    } catch (error) {
      console.error('Error updating order:', error);
      alert('Error al actualizar el pedido: intenta de nuevo.');
    } finally {
      setUpdatingId(null);
    }
  };

  const openWhatsApp = (phone, orderId) => {
    const message = `Hola, quería consultar sobre el pedido #${orderId.slice(0, 8)}`;
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
    window.open(url, '_blank');
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case 'pending': return <Clock className="w-5 h-5" />;
      case 'preparing': return <ChefHat className="w-5 h-5" />;
      case 'ready': return <Truck className="w-5 h-5" />;
      case 'completed': return <CheckCircle className="w-5 h-5" />;
      case 'cancelled': return <XCircle className="w-5 h-5" />;
      default: return <Package className="w-5 h-5" />;
    }
  };

  const getStatusLabel = (status) => {
    switch (status) {
      case 'pending': return 'Pendiente';
      case 'paid': return 'Pagado';
      case 'preparing': return 'En Preparación';
      case 'ready': return 'Listo / En Camino';
      case 'completed': return 'Completado';
      case 'cancelled': return 'Cancelado';
      default: return status;
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'pending': return 'bg-yellow-100 text-yellow-800 border-yellow-200';
      case 'paid': return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      case 'preparing': return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'ready': return 'bg-purple-100 text-purple-800 border-purple-200';
      case 'completed': return 'bg-green-100 text-green-800 border-green-200';
      case 'cancelled': return 'bg-red-100 text-red-800 border-red-200';
      default: return 'bg-gray-100 text-gray-800 border-gray-200';
    }
  };

  const getNextStatus = (currentStatus) => {
    switch (currentStatus) {
      case 'pending':
      case 'paid': return 'preparing';
      case 'preparing': return 'ready';
      case 'ready': return 'completed';
      default: return null;
    }
  };

  const getNextStatusLabel = (currentStatus) => {
    switch (currentStatus) {
      case 'pending':
      case 'paid': return 'Iniciar Preparación';
      case 'preparing': return 'Marcar Listo';
      case 'ready': return 'Marcar Completado';
      default: return null;
    }
  };

  const getNextStatusIcon = (currentStatus) => {
    switch (currentStatus) {
      case 'pending':
      case 'paid': return <ChefHat className="w-4 h-4" />;
      case 'preparing': return <Truck className="w-4 h-4" />;
      case 'ready': return <CheckCircle className="w-4 h-4" />;
      default: return null;
    }
  };

  const formatDate = (dateString) => {
    const date = new Date(dateString);
    return new Intl.DateTimeFormat('es-DO', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  };

  const filters = [
    { value: 'all', label: 'Todos', icon: Package, color: 'gray' },
    { value: 'pending', label: 'Pendientes', icon: Clock, color: 'yellow' },
    { value: 'paid', label: 'Pagados', icon: CreditCard, color: 'emerald' },
    { value: 'preparing', label: 'En Preparación', icon: ChefHat, color: 'blue' },
    { value: 'ready', label: 'Listos', icon: Truck, color: 'purple' },
    { value: 'completed', label: 'Completados', icon: CheckCircle, color: 'green' },
    { value: 'cancelled', label: 'Cancelados', icon: XCircle, color: 'red' },
  ];

  const getOrdersByStatus = (status) => {
    if (status === 'all') return orders;
    return orders.filter(order => order.status === status);
  };

  const orderSummary = [
    { label: 'Pedidos recibidos', value: orders.length, detail: 'Total en tu historial' },
    { label: 'Por atender', value: orders.filter((order) => ['pending', 'paid'].includes(order.status)).length, detail: 'Requieren una acción' },
    { label: 'En preparación', value: orders.filter((order) => order.status === 'preparing').length, detail: 'En proceso ahora' },
    { label: 'Completados', value: orders.filter((order) => order.status === 'completed').length, detail: 'Pedidos finalizados' },
  ];

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Toast de nuevo pedido */}
      <AnimatePresence>
        {newOrderToast && (
          <motion.div
            initial={{ opacity: 0, y: -60 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -60 }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-full max-w-sm px-4"
          >
            <div className="bg-emerald-500 text-white rounded-2xl shadow-2xl p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0 animate-pulse">
                <BellRing className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-sm">🔔 ¡Nuevo pedido!</p>
                <p className="text-xs text-emerald-50 truncate">
                  #{newOrderToast.id.slice(0, 8)} · {newOrderToast.customer_name} · $
                  {parseFloat(newOrderToast.total_amount).toFixed(2)}
                </p>
              </div>
              <button
                onClick={() => setNewOrderToast(null)}
                className="text-white/70 hover:text-white text-xs font-semibold shrink-0"
              >
                Cerrar
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mx-auto max-w-[1440px] px-4 py-7 sm:px-6 lg:px-10 lg:py-10">
        <section className="mb-7 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Operaciones de venta
            </div>
            <h1 className="text-3xl font-semibold tracking-[-0.04em] text-[#17231d] dark:text-white sm:text-[2.5rem]">Pedidos</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-[#68766e] dark:text-zinc-400">Supervisa cada compra desde que llega hasta que se entrega al cliente.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setSoundEnabled(!soundEnabled)}
              title={soundEnabled ? 'Desactivar sonido de nuevos pedidos' : 'Activar sonido de nuevos pedidos'}
              aria-pressed={soundEnabled}
              className={`flex h-10 items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors ${soundEnabled ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-400/10 dark:text-emerald-300' : 'border-[#e3e9e2] bg-white text-[#758178] dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400'}`}
            >
              {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              Sonido {soundEnabled ? 'activo' : 'apagado'}
            </button>
            <div className="flex items-center gap-1 rounded-xl border border-[#e3e9e2] bg-white p-1 dark:border-zinc-800 dark:bg-zinc-900">
              <button onClick={() => setViewMode('kanban')} aria-pressed={viewMode === 'kanban'} className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${viewMode === 'kanban' ? 'bg-[#1e3b29] text-white dark:bg-emerald-300 dark:text-[#102016]' : 'text-[#758178] hover:bg-[#f3f6f2] dark:text-zinc-400 dark:hover:bg-zinc-800'}`}>
                <Package className="mr-1.5 inline h-4 w-4" /> Kanban
              </button>
              <button onClick={() => setViewMode('list')} aria-pressed={viewMode === 'list'} className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${viewMode === 'list' ? 'bg-[#1e3b29] text-white dark:bg-emerald-300 dark:text-[#102016]' : 'text-[#758178] hover:bg-[#f3f6f2] dark:text-zinc-400 dark:hover:bg-zinc-800'}`}>
                <Eye className="mr-1.5 inline h-4 w-4" /> Lista
              </button>
            </div>
          </div>
        </section>

        <section aria-label="Resumen de pedidos" className="mb-7 grid grid-cols-2 gap-3 xl:grid-cols-4">
          {orderSummary.map((item, index) => (
            <article key={item.label} className="rounded-2xl border border-[#e4e9e3] bg-white p-4 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19] sm:p-5">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#758178] dark:text-zinc-400 sm:text-[11px]">{item.label}</p>
              <p className="mt-3 text-2xl font-semibold leading-none tracking-tight text-[#17231d] dark:text-white">{item.value.toLocaleString('es-DO')}</p>
              <p className="mt-2 text-[11px] text-[#849087] dark:text-zinc-500">{item.detail}</p>
            </article>
          ))}
        </section>

        {viewMode === 'kanban' ? (
          /* KANBAN BOARD */
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            {filters.slice(1).map(({ value, label, icon: Icon, color }) => {
              const statusOrders = getOrdersByStatus(value);
              const styles = KANBAN_STYLES[color] || KANBAN_STYLES.blue;
              return (
                <div key={value} className="flex flex-col">
                  {/* Column Header */}
                  <div className={`flex items-center gap-2 px-4 py-3 rounded-t-2xl border-b-2 ${styles.header}`}>
                    <Icon className={`w-5 h-5 ${styles.icon}`} />
                    <h3 className={`font-bold ${styles.title}`}>
                      {label}
                    </h3>
                    <span className={`ml-auto px-2 py-0.5 rounded-full text-xs font-bold ${styles.count}`}>
                      {statusOrders.length}
                    </span>
                  </div>

                  {/* Orders in this status */}
                  <div className="min-h-[420px] flex-1 space-y-3 rounded-b-2xl border border-t-0 border-[#e7ece6] bg-[#f0f3ef] p-3 dark:border-zinc-800 dark:bg-[#101813]">
                    <AnimatePresence mode="popLayout">
                      {statusOrders.map((order, index) => (
                        <motion.div
                          key={order.id}
                          initial={{ opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.9 }}
                          transition={{ delay: index * 0.05 }}
                          className="cursor-pointer rounded-2xl border border-[#e5eae4] bg-white p-4 shadow-[0_4px_14px_-12px_rgba(20,40,28,0.35)] transition-all hover:-translate-y-0.5 hover:border-[#cbd8ce] hover:shadow-md dark:border-zinc-800 dark:bg-[#18231d] dark:hover:border-zinc-700"
                          onClick={() => setSelectedOrder(selectedOrder?.id === order.id ? null : order)}
                        >
                          {/* Order Header */}
                          <div className="flex items-start justify-between mb-3">
                            <div>
                              <h4 className="font-bold text-text text-sm">
                                #{order.id.slice(0, 8)}
                              </h4>
                              <p className="text-xs text-text/60 mt-0.5">
                                {formatDate(order.created_at)}
                              </p>
                            </div>
                            <span className={`px-2 py-1 rounded-lg text-[10px] font-bold border ${getStatusColor(order.status)}`}>
                              {getStatusLabel(order.status)}
                            </span>
                          </div>

                          {/* Customer Info */}
                          <div className="space-y-1.5 mb-3">
                            <p className="text-sm font-medium text-text flex items-center gap-1.5">
                              <User className="w-3.5 h-3.5 text-text/40" />
                              {order.customer_name}
                            </p>
                            {order.customer_phone && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openWhatsApp(order.customer_phone, order.id);
                                }}
                                className="text-xs text-green-600 hover:text-green-700 font-medium flex items-center gap-1"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                {order.customer_phone}
                              </button>
                            )}
                            {order.delivery_address && (
                              <p className="text-xs text-text/60 flex items-start gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-text/40 mt-0.5 shrink-0" />
                                {order.delivery_address}
                              </p>
                            )}
                          </div>

                          {/* Total */}
                          <div className="flex items-center justify-between pt-3 border-t border-gray-100 dark:border-zinc-700">
                            <span className="text-xs text-text/60">Total</span>
                            <span className="text-lg font-bold text-primary">
                              ${parseFloat(order.total_amount).toFixed(2)}
                            </span>
                          </div>

                          {/* Imprimir Ticket Térmico */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              openPrintTicket(order, storeProfile);
                            }}
                            className="w-full mt-3 px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-zinc-200 dark:hover:bg-zinc-600 transition-colors"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Imprimir Ticket
                          </button>

                          {/* Quick Actions */}
                          {getNextStatus(order.status) && (
                            <button
                              disabled={updatingId === order.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                updateOrderStatus(order.id, getNextStatus(order.status));
                              }}
                              className={`w-full mt-3 px-3 py-2 rounded-lg text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed ${
                                order.status === 'pending' ? 'bg-blue-500' :
                                order.status === 'preparing' ? 'bg-purple-500' :
                                'bg-green-500'
                              }`}
                            >
                              {updatingId === order.id ? (
                                <span className="inline-block w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                              ) : (
                                getNextStatusIcon(order.status)
                              )}
                              {updatingId === order.id ? 'Procesando…' : getNextStatusLabel(order.status)}
                              {updatingId !== order.id && <ArrowRight className="w-3.5 h-3.5" />}
                            </button>
                          )}

                          {(order.status === 'pending' || order.status === 'preparing') && (
                            <button
                              disabled={updatingId === order.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (confirm('¿Estás seguro de cancelar este pedido?')) {
                                  updateOrderStatus(order.id, 'cancelled');
                                }
                              }}
                              className="w-full mt-2 px-3 py-2 rounded-lg bg-red-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-red-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              {updatingId === order.id ? 'Procesando…' : 'Cancelar'}
                            </button>
                          )}
                        </motion.div>
                      ))}
                    </AnimatePresence>

                    {statusOrders.length === 0 && (
                      <div className="text-center py-12 text-text/40">
                        <Package className="w-12 h-12 mx-auto mb-2 opacity-50" />
                        <p className="text-sm">Sin pedidos</p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* LIST VIEW */
          <div className="space-y-4">
            {orders.length === 0 ? (
              <div className="bg-card rounded-theme-xl p-12 border border-secondary/10 text-center">
                <Package className="w-16 h-16 text-text/20 mx-auto mb-4" />
                <h3 className="text-xl font-bold text-text mb-2">No hay pedidos</h3>
                <p className="text-text/60">
                  Los pedidos aparecerán aquí cuando los clientes realicen compras
                </p>
              </div>
            ) : (
              orders.map((order, index) => (
                <motion.div
                  key={order.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.05 }}
                  className="bg-card rounded-theme-xl p-6 border border-secondary/10 hover:border-primary/20 transition-all"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    {/* Información del pedido */}
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-3">
                        <h3 className="font-bold text-text text-lg">
                          Pedido #{order.id.slice(0, 8)}
                        </h3>
                        <span className={`
                          px-3 py-1 rounded-full text-xs font-medium border
                          flex items-center gap-1
                          ${getStatusColor(order.status)}
                        `}>
                          {getStatusIcon(order.status)}
                          {getStatusLabel(order.status)}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                        <div>
                          <span className="text-text/50">Cliente:</span>
                          <p className="font-medium text-text">{order.customer_name}</p>
                        </div>
                        {order.customer_phone && (
                          <div>
                            <span className="text-text/50">Teléfono:</span>
                            <button
                              onClick={() => openWhatsApp(order.customer_phone, order.id)}
                              className="font-medium text-green-600 hover:text-green-700 flex items-center gap-1"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              {order.customer_phone}
                            </button>
                          </div>
                        )}
                        {order.delivery_address && (
                          <div>
                            <span className="text-text/50">Dirección:</span>
                            <p className="font-medium text-text">{order.delivery_address}</p>
                          </div>
                        )}
                        {order.delivery_method && (
                          <div>
                            <span className="text-text/50">Entrega:</span>
                            <p className="font-medium text-text">{order.delivery_method}</p>
                          </div>
                        )}
                        {order.payment_method && (
                          <div>
                            <span className="text-text/50">Pago:</span>
                            <p className="font-medium text-text">{order.payment_method}</p>
                          </div>
                        )}
                        <div>
                          <span className="text-text/50">Total:</span>
                          <p className="font-bold text-primary text-lg">
                            ${parseFloat(order.total_amount).toFixed(2)}
                          </p>
                        </div>
                        <div>
                          <span className="text-text/50">Fecha:</span>
                          <p className="font-medium text-text">{formatDate(order.created_at)}</p>
                        </div>
                      </div>

                      {order.notes && (
                        <div className="mt-3 p-3 bg-secondary/5 rounded-theme-lg">
                          <span className="text-text/50 text-sm">Notas:</span>
                          <p className="text-sm text-text mt-1">{order.notes}</p>
                        </div>
                      )}

                      {/* Items del pedido */}
                      <div className="mt-4">
                        <button
                          onClick={() => setSelectedOrder(selectedOrder?.id === order.id ? null : order)}
                          className="text-sm text-primary hover:text-primary/80 font-medium flex items-center gap-1"
                        >
                          <Eye className="w-4 h-4" />
                          {selectedOrder?.id === order.id ? 'Ocultar' : 'Ver'} detalles del pedido
                        </button>

                        {selectedOrder?.id === order.id && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            className="mt-3 p-4 bg-secondary/5 rounded-theme-lg"
                          >
                            <h4 className="font-bold text-text mb-3">Productos:</h4>
                            <div className="space-y-2">
                              {Array.isArray(order.items) && order.items.length > 0 ? order.items.map((item, idx) => (
                                <div key={idx} className="flex justify-between items-start text-sm">
                                  <div className="flex-1">
                                    <p className="font-medium text-text">{item.name}</p>
                                    {item.selectedOptions && item.selectedOptions.length > 0 && (
                                      <p className="text-text/60 text-xs">
                                        {item.selectedOptions.map(opt => opt.label).join(', ')}
                                      </p>
                                    )}
                                    <p className="text-text/50 text-xs">
                                      Cantidad: {item.quantity} × ${Number(item.price || 0).toFixed(2)}
                                    </p>
                                  </div>
                                  <p className="font-bold text-text">
                                    ${(Number(item.price || 0) * Number(item.quantity || 0)).toFixed(2)}
                                  </p>
                                </div>
                              )) : <p className="text-sm text-text/60">No hay detalles de productos disponibles para este pedido.</p>}
                            </div>
                          </motion.div>
                        )}
                      </div>
                    </div>

                    {/* Acciones */}
                    <div className="flex flex-col gap-2 lg:min-w-[200px]">
                      {/* Abrir chat de WhatsApp con el cliente */}
                      <button
                        onClick={() => {
                          const cleanPhone = String(order.customer_phone || storeProfile?.phone_whatsapp || '').replace(/\D/g, '');
                          if (!cleanPhone) { alert('No hay número registrado para este pedido'); return; }
                          const msg = `¡Hola ${order.customer_name || ''}! 🙌 Soy del local *${storeProfile?.business_name || ''}*. Tu pedido #${String(order.id).slice(-8)} está ${order.status === 'ready' ? 'listo para retirar ✅' : 'en preparación 👨‍🍳'}.`;
                          window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank');
                        }}
                        className="w-full px-4 py-2 bg-[#25D366] text-white rounded-theme-lg hover:bg-[#1fb959] transition-colors font-medium flex items-center justify-center gap-2"
                      >
                        <MessageCircle className="w-4 h-4" />
                        Chat WhatsApp
                      </button>
                      {/* Imprimir Ticket Térmico */}
                      <button
                        onClick={() => openPrintTicket(order, storeProfile)}
                        className="w-full px-4 py-2 bg-zinc-100 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200 rounded-theme-lg hover:bg-zinc-200 dark:hover:bg-zinc-600 transition-colors font-medium flex items-center justify-center gap-2"
                      >
                        <Printer className="w-4 h-4" />
                        Imprimir Ticket
                      </button>
                      {getNextStatus(order.status) && (
                        <button
                          disabled={updatingId === order.id}
                          onClick={() => updateOrderStatus(order.id, getNextStatus(order.status))}
                          className={`w-full px-4 py-2 text-white rounded-theme-lg hover:opacity-90 transition-opacity font-medium flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                            order.status === 'pending' ? 'bg-blue-500' :
                            order.status === 'preparing' ? 'bg-purple-500' :
                            'bg-green-500'
                          }`}
                        >
                          {updatingId === order.id ? (
                            <span className="inline-block w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                          ) : (
                            getNextStatusIcon(order.status)
                          )}
                          {updatingId === order.id ? 'Procesando…' : getNextStatusLabel(order.status)}
                          {updatingId !== order.id && <ArrowRight className="w-4 h-4" />}
                        </button>
                      )}
                      {(order.status === 'pending' || order.status === 'preparing') && (
                        <button
                          disabled={updatingId === order.id}
                          onClick={() => {
                            if (confirm('¿Estás seguro de cancelar este pedido?')) {
                              updateOrderStatus(order.id, 'cancelled');
                            }
                          }}
                          className="w-full px-4 py-2 bg-red-500 text-white rounded-theme-lg hover:bg-red-600 transition-colors font-medium flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <XCircle className="w-4 h-4" />
                          {updatingId === order.id ? 'Procesando…' : 'Cancelar Pedido'}
                        </button>
                      )}
                    </div>
                  </div>
                </motion.div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
