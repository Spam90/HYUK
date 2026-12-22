'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Megaphone, Plus, Edit2, Trash2, Percent, DollarSign, Clock,
  Tag, Save, Loader2, X, ToggleLeft, ToggleRight, CalendarDays,
  BellRing, Copy, CheckCircle
} from 'lucide-react';
import { useRouter } from 'next/navigation';

export const dynamic = 'force-dynamic';

const DEFAULT_MARKETING = {
  showAnnouncementBar: true,
  announcementText: '🎉 ¡Usa el cupón HYUK10 para obtener 10% de descuento en tu primer pedido!',
  showPopup: false,
  popupTitle: '🎁 ¡Bienvenido a nuestra tienda!',
  popupText: 'Obtén un 10% de descuento en tu primer pedido usando el cupón HYUK10.',
  popupButtonLabel: '¡Comenzar!',
};

export default function MarketingPage() {
  const [coupons, setCoupons] = useState([]);
  const [marketing, setMarketing] = useState(DEFAULT_MARKETING);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('coupons');
  const [showModal, setShowModal] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState(null);
  const [copiedCode, setCopiedCode] = useState(null);
  const router = useRouter();

  const [supabase, setSupabase] = useState(null);
  const [userId, setUserId] = useState(null);

  useEffect(() => {
    import('@/lib/supabase/client').then(({ createClient }) => {
      setSupabase(createClient());
    });
  }, []);

  const loadData = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.push('/login');
        return;
      }
      setUserId(user.id);

      const { data: profile } = await supabase
        .from('profiles')
        .select('settings, business_name')
        .eq('id', user.id)
        .single();

      if (profile?.settings?.marketing) {
        setMarketing({ ...DEFAULT_MARKETING, ...profile.settings.marketing });
      }

      const { data: couponsData } = await supabase
        .from('coupons')
        .select('*')
        .eq('store_id', user.id)
        .order('created_at', { ascending: false });

      setCoupons(couponsData || []);
    } catch (error) {
      console.error('Error loading marketing data:', error);
      alert('Error al cargar datos de marketing. Verifica que el schema SQL (tabla coupons) esté ejecutado.');
    } finally {
      setLoading(false);
    }
  }, [router, supabase]);

  useEffect(() => {
    if (supabase) loadData();
  }, [loadData, supabase]);

  const [formData, setFormData] = useState({
    code: '',
    discount_type: 'percent',
    discount_value: '',
    max_uses: '',
    expires_at: '',
    is_active: true,
  });

  const resetForm = () => {
    setFormData({
      code: '',
      discount_type: 'percent',
      discount_value: '',
      max_uses: '',
      expires_at: '',
      is_active: true,
    });
  };

  const openCreateModal = () => {
    setEditingCoupon(null);
    resetForm();
    setShowModal(true);
  };

  const openEditModal = (coupon) => {
    setEditingCoupon(coupon);
    setFormData({
      code: coupon.code,
      discount_type: coupon.discount_type,
      discount_value: String(coupon.discount_value),
      max_uses: coupon.max_uses ? String(coupon.max_uses) : '',
      expires_at: coupon.expires_at ? coupon.expires_at.slice(0, 10) : '',
      is_active: coupon.is_active,
    });
    setShowModal(true);
  };

  const handleSubmitCoupon = async (e) => {
    e.preventDefault();
    if (!supabase || !userId) return;

    if (!formData.code.trim() || !formData.discount_value) {
      alert('Completa el código y el valor del descuento');
      return;
    }

    try {
      const couponData = {
        store_id: userId,
        code: String(formData.code).trim().toUpperCase(),
        discount_type: formData.discount_type,
        discount_value: parseFloat(formData.discount_value) || 0,
        max_uses: formData.max_uses ? parseInt(formData.max_uses) : null,
        expires_at: formData.expires_at ? new Date(formData.expires_at).toISOString() : null,
        is_active: formData.is_active,
      };

      let error;
      if (editingCoupon) {
        const result = await supabase.from('coupons').update(couponData).eq('id', editingCoupon.id);
        error = result.error;
      } else {
        const result = await supabase.from('coupons').insert(couponData);
        error = result.error;
      }

      if (error) throw error;

      setShowModal(false);
      resetForm();
      loadData();
      alert('Cupón guardado exitosamente');
    } catch (error) {
      console.error('Error saving coupon:', error);
      // PROMPT 13: mensaje seguro; el detalle técnico queda en el log.
      alert(error.message?.includes('duplicate') || error.message?.includes('23505')
        ? 'Ya existe un cupón con ese código'
        : 'No se pudo guardar el cupón. Intenta de nuevo.');
    }
  };
const handleDeleteCoupon = async (id) => {
    if (!confirm('¿Eliminar este cupón?')) return;
    try {
      const { error } = await supabase.from('coupons').delete().eq('id', id);
      if (error) throw error;
      loadData();
    } catch (error) {
      console.error('Error deleting coupon:', error);
      alert('Error al eliminar el cupón');
    }
  };

  const handleToggleCoupon = async (coupon) => {
    try {
      const { error } = await supabase
        .from('coupons')
        .update({ is_active: !coupon.is_active })
        .eq('id', coupon.id);
      if (error) throw error;
      loadData();
    } catch (error) {
      console.error('Error toggling coupon:', error);
    }
  };

  const handleSaveMarketing = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data: profile } = await supabase
        .from('profiles')
        .select('settings')
        .eq('id', user.id)
        .single();

      const settings = {
        ...(profile?.settings || {}),
        marketing,
      };

      const { error } = await supabase
        .from('profiles')
        .update({ settings })
        .eq('id', user.id);

      if (error) throw error;
      alert('Configuración de promociones guardada');
    } catch (error) {
      console.error('Error saving marketing', error);
      alert('Error al guardar la configuración');
    } finally {
      setSaving(false);
    }
  };

  const copyCode = (code) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1500);
  };

  const getCouponStatus = (coupon) => {
    if (!coupon.is_active) return { label: 'Inactivo', cls: 'bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-gray-300' };
    if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) {
      return { label: 'Expirado', cls: 'bg-red-100 text-red-600' };
    }
    if (coupon.max_uses && (coupon.used_count || 0) >= coupon.max_uses) {
      return { label: 'Agotado', cls: 'bg-orange-100 text-orange-600' };
    }
    return { label: 'Activo', cls: 'bg-green-100 text-green-700' };
  };

  const activeCoupons = coupons.filter((coupon) => getCouponStatus(coupon).label === 'Activo').length;
  const exhaustedCoupons = coupons.filter((coupon) => getCouponStatus(coupon).label === 'Agotado' || getCouponStatus(coupon).label === 'Expirado').length;

  if (loading) {
    return (
      <div className="min-h-screen bg-background px-5 py-10">
        <div className="mx-auto max-w-6xl animate-pulse space-y-6">
          <div className="h-8 w-64 rounded-lg bg-secondary/10" />
          <div className="grid gap-4 md:grid-cols-3"><div className="h-28 rounded-2xl bg-secondary/10" /><div className="h-28 rounded-2xl bg-secondary/10" /><div className="h-28 rounded-2xl bg-secondary/10" /></div>
          <div className="h-72 rounded-2xl bg-secondary/10" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-text">
      <div className="mx-auto max-w-6xl px-4 py-7 sm:px-6 lg:px-8">
        <header className="mb-8 flex flex-col gap-5 border-b border-secondary/10 pb-7 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-primary"><Megaphone className="h-3.5 w-3.5" /> Centro de marketing</div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Marketing y fidelización</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-text/60">Administra incentivos de compra y mensajes visibles en tu catálogo desde un solo lugar.</p>
          </div>
          {activeTab === 'coupons' && <button onClick={openCreateModal} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-95"><Plus className="h-4 w-4" /> Crear cupón</button>}
        </header>

        <section className="mb-7 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-secondary/10 bg-card p-5"><div className="flex items-center justify-between text-sm text-text/55"><span>Cupones creados</span><Tag className="h-4 w-4" /></div><p className="mt-3 text-3xl font-semibold tabular-nums">{coupons.length}</p><p className="mt-1 text-xs text-text/45">Total registrado en tu tienda</p></div>
          <div className="rounded-2xl border border-secondary/10 bg-card p-5"><div className="flex items-center justify-between text-sm text-text/55"><span>Cupones activos</span><CheckCircle className="h-4 w-4" /></div><p className="mt-3 text-3xl font-semibold tabular-nums">{activeCoupons}</p><p className="mt-1 text-xs text-text/45">Disponibles según su estado actual</p></div>
          <div className="rounded-2xl border border-secondary/10 bg-card p-5"><div className="flex items-center justify-between text-sm text-text/55"><span>Agotados o expirados</span><Clock className="h-4 w-4" /></div><p className="mt-3 text-3xl font-semibold tabular-nums">{exhaustedCoupons}</p><p className="mt-1 text-xs text-text/45">Revisa sus límites y fechas</p></div>
        </section>

        <div className="mb-6 flex flex-wrap gap-2 border-b border-secondary/10 pb-3">
          <button onClick={() => setActiveTab('coupons')} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${activeTab === 'coupons' ? 'bg-primary text-white' : 'bg-card text-text/65 hover:bg-secondary/10'}`}><Tag className="h-4 w-4" /> Cupones</button>
          <button onClick={() => setActiveTab('promos')} className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${activeTab === 'promos' ? 'bg-primary text-white' : 'bg-card text-text/65 hover:bg-secondary/10'}`}><BellRing className="h-4 w-4" /> Banners y popups</button>
        </div>

        {activeTab === 'coupons' && <section>
          <div className="mb-4 flex items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Códigos de descuento</h2><p className="mt-1 text-sm text-text/55">Controla el valor, la vigencia y el uso de cada código.</p></div><span className="rounded-full bg-secondary/10 px-3 py-1 text-xs font-medium text-text/60">{coupons.length} {coupons.length === 1 ? 'cupón' : 'cupones'}</span></div>
          {coupons.length === 0 ? <div className="rounded-2xl border border-dashed border-secondary/25 bg-card px-6 py-16 text-center"><div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Tag className="h-6 w-6" /></div><h3 className="text-lg font-semibold">Todavía no hay cupones</h3><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-text/55">Crea un código para ofrecer un descuento porcentual o un monto fijo. Podrás limitar sus usos y definir cuándo vence.</p><button onClick={openCreateModal} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white"><Plus className="h-4 w-4" /> Crear primer cupón</button></div> : <div className="overflow-hidden rounded-2xl border border-secondary/10 bg-card">
            <div className="hidden grid-cols-[minmax(0,1.5fr)_1fr_1fr_auto] gap-4 border-b border-secondary/10 bg-secondary/[0.04] px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-text/45 md:grid"><span>Código y descuento</span><span>Uso</span><span>Vigencia</span><span>Acciones</span></div>
            <div className="divide-y divide-secondary/10">{coupons.map((coupon, index) => { const status = getCouponStatus(coupon); const usage = coupon.max_uses ? `${coupon.used_count || 0} / ${coupon.max_uses}` : `${coupon.used_count || 0} usos`; return <motion.div key={coupon.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index * 0.025, 0.2) }} className="grid gap-4 px-5 py-4 md:grid-cols-[minmax(0,1.5fr)_1fr_1fr_auto] md:items-center">
              <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><button onClick={() => copyCode(coupon.code)} title="Copiar código" className="inline-flex items-center gap-2 rounded-lg border border-primary/15 bg-primary/[0.06] px-3 py-1.5 font-mono text-sm font-bold tracking-wide text-primary hover:bg-primary/10">{coupon.code}{copiedCode === coupon.code ? <CheckCircle className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5 opacity-55" />}</button><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${status.cls}`}>{status.label}</span></div><p className="mt-2 text-sm font-medium">{coupon.discount_type === 'percent' ? `${Number(coupon.discount_value).toLocaleString('es-DO')}% de descuento` : `${Number(coupon.discount_value).toLocaleString('es-DO', { minimumFractionDigits: 2 })} de descuento`}</p></div>
              <div><p className="text-xs text-text/45 md:hidden">Usos</p><p className="text-sm font-medium tabular-nums">{usage}</p>{coupon.max_uses ? <div className="mt-2 h-1.5 max-w-28 overflow-hidden rounded-full bg-secondary/10"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, ((coupon.used_count || 0) / coupon.max_uses) * 100)}%` }} /></div> : <p className="mt-1 text-xs text-text/45">Sin límite definido</p>}</div>
              <div><p className="text-xs text-text/45 md:hidden">Vigencia</p><p className="text-sm">{coupon.expires_at ? new Date(coupon.expires_at).toLocaleDateString('es-DO') : 'Sin expiración'}</p></div>
              <div className="flex items-center gap-1"><button onClick={() => handleToggleCoupon(coupon)} aria-label={coupon.is_active ? 'Desactivar cupón' : 'Activar cupón'} className={`rounded-lg px-2.5 py-2 text-xs font-semibold ${coupon.is_active ? 'bg-primary/10 text-primary' : 'bg-secondary/10 text-text/60'}`}>{coupon.is_active ? 'Desactivar' : 'Activar'}</button><button onClick={() => openEditModal(coupon)} aria-label="Editar cupón" className="rounded-lg p-2 text-text/55 hover:bg-secondary/10 hover:text-text"><Edit2 className="h-4 w-4" /></button><button onClick={() => handleDeleteCoupon(coupon.id)} aria-label="Eliminar cupón" className="rounded-lg p-2 text-text/45 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button></div>
            </motion.div>})}</div>
          </div>}
        </section>}

        {activeTab === 'promos' && <form onSubmit={handleSaveMarketing} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-5">
            <section className="rounded-2xl border border-secondary/10 bg-card p-5 sm:p-6"><div className="mb-5 flex items-start justify-between gap-4"><div><div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><BellRing className="h-5 w-5" /></div><h2 className="text-lg font-semibold">Barra de anuncio</h2><p className="mt-1 text-sm text-text/55">Mensaje horizontal en la parte superior del catálogo.</p></div><button type="button" onClick={() => setMarketing({ ...marketing, showAnnouncementBar: !marketing.showAnnouncementBar })} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${marketing.showAnnouncementBar ? 'bg-primary/10 text-primary' : 'bg-secondary/10 text-text/55'}`}>{marketing.showAnnouncementBar ? 'Visible' : 'Oculta'}</button></div>
              {marketing.showAnnouncementBar && <div><label className="mb-2 block text-sm font-medium" htmlFor="announcementText">Contenido del anuncio</label><input id="announcementText" maxLength={180} value={marketing.announcementText} onChange={(e) => setMarketing({ ...marketing, announcementText: e.target.value })} placeholder="Escribe un mensaje breve para tus clientes" className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none transition focus:border-primary" /><p className="mt-2 text-right text-xs text-text/40">{marketing.announcementText.length}/180 caracteres</p></div>}
            </section>
            <section className="rounded-2xl border border-secondary/10 bg-card p-5 sm:p-6"><div className="mb-5 flex items-start justify-between gap-4"><div><div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Megaphone className="h-5 w-5" /></div><h2 className="text-lg font-semibold">Popup de bienvenida</h2><p className="mt-1 text-sm text-text/55">Presenta una promoción o información al entrar a la tienda.</p></div><button type="button" onClick={() => setMarketing({ ...marketing, showPopup: !marketing.showPopup })} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${marketing.showPopup ? 'bg-primary/10 text-primary' : 'bg-secondary/10 text-text/55'}`}>{marketing.showPopup ? 'Activo' : 'Inactivo'}</button></div>
              {marketing.showPopup && <div className="space-y-4"><div><label className="mb-2 block text-sm font-medium" htmlFor="popupTitle">Título</label><input id="popupTitle" maxLength={90} value={marketing.popupTitle} onChange={(e) => setMarketing({ ...marketing, popupTitle: e.target.value })} className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div><div><label className="mb-2 block text-sm font-medium" htmlFor="popupText">Mensaje</label><textarea id="popupText" maxLength={400} rows={4} value={marketing.popupText} onChange={(e) => setMarketing({ ...marketing, popupText: e.target.value })} className="w-full resize-y rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /><p className="mt-1 text-right text-xs text-text/40">{marketing.popupText.length}/400 caracteres</p></div><div><label className="mb-2 block text-sm font-medium" htmlFor="popupButtonLabel">Texto del botón</label><input id="popupButtonLabel" maxLength={32} value={marketing.popupButtonLabel} onChange={(e) => setMarketing({ ...marketing, popupButtonLabel: e.target.value })} className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div></div>}
            </section>
            <div className="flex justify-end"><button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{saving ? 'Guardando...' : 'Guardar configuración'}</button></div>
          </div>
          <aside className="h-fit rounded-2xl border border-secondary/10 bg-card p-5"><p className="text-xs font-semibold uppercase tracking-wider text-text/45">Vista previa</p><h3 className="mt-1 text-base font-semibold">Mensajes de tu catálogo</h3><div className="mt-5 overflow-hidden rounded-xl border border-secondary/10 bg-background"><div className="border-b border-secondary/10 px-3 py-2 text-center text-[10px] font-semibold uppercase tracking-widest text-text/35">Tu tienda</div>{marketing.showAnnouncementBar ? <div className="bg-primary px-3 py-2 text-center text-xs font-medium text-white">{marketing.announcementText || 'Tu anuncio aparecerá aquí'}</div> : <div className="px-3 py-3 text-center text-xs text-text/35">Barra de anuncio oculta</div>}<div className="p-4"><div className="mb-3 h-24 rounded-lg bg-secondary/10" /><div className="h-2 w-3/4 rounded bg-secondary/15" /><div className="mt-2 h-2 w-1/2 rounded bg-secondary/10" />{marketing.showPopup && <div className="mt-4 rounded-xl border border-primary/20 bg-card p-3 shadow-sm"><p className="text-sm font-semibold">{marketing.popupTitle || 'Título del popup'}</p><p className="mt-1 text-xs leading-5 text-text/55">{marketing.popupText || 'El mensaje aparecerá aquí.'}</p><span className="mt-3 inline-block rounded-lg bg-primary px-3 py-1.5 text-[10px] font-semibold text-white">{marketing.popupButtonLabel || 'Continuar'}</span></div>}</div></div><p className="mt-3 text-xs leading-5 text-text/45">Previsualización orientativa. La apariencia final utiliza los colores de tu catálogo.</p></aside>
        </form>}
      </div>

      <AnimatePresence>{showModal && <><motion.button type="button" aria-label="Cerrar modal" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-40 cursor-default bg-black/55 backdrop-blur-sm" onClick={() => setShowModal(false)} /><motion.div initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.98 }} className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4"><div className="pointer-events-auto my-auto max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-secondary/10 bg-card p-5 shadow-2xl sm:p-7"><div className="mb-6 flex items-start justify-between"><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Promociones</p><h2 className="mt-1 text-2xl font-semibold">{editingCoupon ? 'Editar cupón' : 'Nuevo cupón'}</h2><p className="mt-1 text-sm text-text/50">Define las condiciones del código de descuento.</p></div><button type="button" onClick={() => setShowModal(false)} className="rounded-lg p-2 text-text/45 hover:bg-secondary/10"><X className="h-5 w-5" /></button></div>
        <form onSubmit={handleSubmitCoupon} className="space-y-4"><div><label className="mb-2 block text-sm font-medium" htmlFor="couponCode">Código del cupón</label><input id="couponCode" required maxLength={40} pattern="[A-Z0-9_-]+" title="Usa letras, números, guion o guion bajo, sin espacios" value={formData.code} onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase().replace(/\s/g, '') })} placeholder="BIENVENIDA10" className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 font-mono text-sm font-bold uppercase outline-none focus:border-primary" /></div><div className="grid gap-4 sm:grid-cols-2"><div><label className="mb-2 block text-sm font-medium" htmlFor="discountType">Tipo de descuento</label><select id="discountType" value={formData.discount_type} onChange={(e) => setFormData({ ...formData, discount_type: e.target.value })} className="w-full rounded-xl border border-secondary/15 bg-background px-3 py-3 text-sm outline-none focus:border-primary"><option value="percent">Porcentaje (%)</option><option value="fixed">Monto fijo</option></select></div><div><label className="mb-2 block text-sm font-medium" htmlFor="discountValue">Valor</label><input id="discountValue" required type="number" min="0.01" max={formData.discount_type === 'percent' ? '100' : undefined} step="0.01" value={formData.discount_value} onChange={(e) => setFormData({ ...formData, discount_value: e.target.value })} className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div><div><label className="mb-2 block text-sm font-medium" htmlFor="maxUses">Límite de usos</label><input id="maxUses" type="number" min="1" step="1" value={formData.max_uses} onChange={(e) => setFormData({ ...formData, max_uses: e.target.value })} placeholder="Sin límite" className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div><div><label className="mb-2 block text-sm font-medium" htmlFor="expiresAt">Fecha de expiración</label><input id="expiresAt" type="date" value={formData.expires_at} onChange={(e) => setFormData({ ...formData, expires_at: e.target.value })} className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div></div><label className="flex items-center gap-3 rounded-xl border border-secondary/10 p-3 text-sm"><input type="checkbox" checked={formData.is_active} onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })} className="h-4 w-4 accent-[var(--primary)]" /> Activar cupón al guardarlo</label><div className="flex flex-col-reverse gap-2 border-t border-secondary/10 pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={() => setShowModal(false)} className="rounded-xl border border-secondary/15 px-4 py-3 text-sm font-semibold">Cancelar</button><button type="submit" className="rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white">{editingCoupon ? 'Guardar cambios' : 'Crear cupón'}</button></div></form>
      </div></motion.div></>}</AnimatePresence>
    </div>
  );
}