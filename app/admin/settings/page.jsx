'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { 
  Store, Mail, Phone, Save, Loader2, Clock, Truck, DollarSign,
  CreditCard, Ban, CheckCircle, Globe
} from 'lucide-react';
import { useRouter } from 'next/navigation';

export const dynamic = 'force-dynamic';

const DEFAULT_SCHEDULE = {
  monday: { open: '09:00', close: '18:00', enabled: true },
  tuesday: { open: '09:00', close: '18:00', enabled: true },
  wednesday: { open: '09:00', close: '18:00', enabled: true },
  thursday: { open: '09:00', close: '18:00', enabled: true },
  friday: { open: '09:00', close: '18:00', enabled: true },
  saturday: { open: '09:00', close: '14:00', enabled: true },
  sunday: { open: '00:00', close: '00:00', enabled: false },
};

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [activeTab, setActiveTab] = useState('general');
  const [formData, setFormData] = useState({
    // Información general
    business_name: '',
    description: '',
    tagline: '',
    phone_whatsapp: '',
    phone_secondary: '',
    email: '',
    address: '',
    instagram_url: '',
    // Logística
    delivery_enabled: true,
    delivery_cost: 3.00,
    minimum_order: 0,
    pickup_enabled: true,
    // Métodos de pago
    payment_methods: {
      cash: true,
      transfer: true,
      card: true,
    },
    transfer_instructions: '',
    // Horarios
    is_open: true,
    schedule: DEFAULT_SCHEDULE,
  });
  const router = useRouter();

  // Lazy load Supabase client
  const [supabase, setSupabase] = useState(null);

  useEffect(() => {
    import('@/lib/supabase/client').then(({ createClient }) => {
      setSupabase(createClient());
    });
  }, []);

  const loadSettings = useCallback(async () => {
    if (!supabase) return;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.push('/login');
        return;
      }

      const { data: profile, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();

      if (error) throw error;

      if (profile) {
        const settings = profile.settings || {};
        setFormData({
          // Información general
          business_name: profile.business_name || '',
          description: settings.description || '',
          tagline: profile.tagline || '',
          phone_whatsapp: profile.phone_whatsapp || '',
          phone_secondary: settings.phone_secondary || '',
          email: profile.email || user.email || '',
          address: settings.address || '',
          instagram_url: settings.instagram_url || '',
          // Logística
          delivery_enabled: settings.delivery_enabled ?? true,
          delivery_cost: settings.delivery_cost ?? 3.00,
          minimum_order: settings.minimum_order ?? 0,
          pickup_enabled: settings.pickup_enabled ?? true,
          // Métodos de pago
          payment_methods: settings.payment_methods || {
            cash: true,
            transfer: true,
            card: true,
          },
          transfer_instructions: settings.transfer_instructions || '',
          // Horarios
          is_open: settings.is_open ?? true,
          schedule: settings.schedule || DEFAULT_SCHEDULE,
        });
      }
    } catch (error) {
      console.error('Error loading settings:', error);
      setLoadError('No se pudo cargar la configuración. Recarga la página para intentarlo de nuevo.');
    } finally {
      setLoading(false);
    }
  }, [router, supabase]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('settings')
        .eq('id', user.id)
        .single();
      if (profileError) throw profileError;

      const { error } = await supabase
        .from('profiles')
        .update({
          // Información general
          business_name: formData.business_name,
          tagline: formData.tagline,
          phone_whatsapp: formData.phone_whatsapp,
          email: formData.email,
          // Configuración en settings JSONB
          settings: {
            ...(profile?.settings || {}),
            description: formData.description,
            phone_secondary: formData.phone_secondary,
            address: formData.address,
            instagram_url: formData.instagram_url,
            delivery_enabled: formData.delivery_enabled,
            delivery_cost: formData.delivery_cost,
            minimum_order: formData.minimum_order,
            pickup_enabled: formData.pickup_enabled,
            payment_methods: formData.payment_methods,
            transfer_instructions: formData.transfer_instructions,
            is_open: formData.is_open,
            schedule: formData.schedule,
          },
        })
        .eq('id', user.id);

      if (error) throw error;

      alert('Configuración guardada exitosamente');
    } catch (error) {
      console.error('Error saving settings:', error);
      alert('Error al guardar la configuración');
    } finally {
      setSaving(false);
    }
  };

  const updateField = (field, value) => setFormData((current) => ({ ...current, [field]: value }));
  const updatePayment = (field, value) => setFormData((current) => ({ ...current, payment_methods: { ...current.payment_methods, [field]: value } }));
  const updateDay = (day, updates) => setFormData((current) => ({ ...current, schedule: { ...current.schedule, [day]: { ...current.schedule[day], ...updates } } }));
  const dayLabels = { monday: 'Lunes', tuesday: 'Martes', wednesday: 'Miércoles', thursday: 'Jueves', friday: 'Viernes', saturday: 'Sábado', sunday: 'Domingo' };

  if (loading) return <div className="min-h-screen bg-background px-5 py-10"><div className="mx-auto max-w-5xl animate-pulse space-y-5"><div className="h-9 w-64 rounded-lg bg-secondary/10" /><div className="h-16 rounded-xl bg-secondary/10" /><div className="h-96 rounded-2xl bg-secondary/10" /></div></div>;

  return (
    <div className="min-h-screen bg-background text-text">
      <div className="mx-auto max-w-5xl px-4 py-7 sm:px-6 lg:px-8">
        <header className="mb-7 flex flex-col gap-4 border-b border-secondary/10 pb-6 sm:flex-row sm:items-end sm:justify-between"><div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary">Administración de tienda</p><h1 className="text-3xl font-semibold tracking-tight">Configuración</h1><p className="mt-2 text-sm text-text/55">Información pública, métodos de entrega, pagos y horarios.</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => router.push('/admin/settings/domain')} className="inline-flex items-center gap-2 rounded-xl border border-secondary/15 px-4 py-2.5 text-sm font-semibold hover:bg-secondary/5"><Globe className="h-4 w-4" /> Dominio</button><button form="store-settings-form" type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:brightness-95 disabled:opacity-60">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{saving ? 'Guardando...' : 'Guardar cambios'}</button></div></header>
        {loadError && <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{loadError}</div>}
        <div className="mb-5 grid gap-3 sm:grid-cols-3"><div className="rounded-xl border border-secondary/10 bg-card p-4"><p className="text-xs text-text/50">Estado de la tienda</p><p className={`mt-2 text-sm font-semibold ${formData.is_open ? 'text-primary' : 'text-red-600'}`}>{formData.is_open ? 'Abierta manualmente' : 'Cerrada manualmente'}</p></div><div className="rounded-xl border border-secondary/10 bg-card p-4"><p className="text-xs text-text/50">Entrega a domicilio</p><p className="mt-2 text-sm font-semibold">{formData.delivery_enabled ? 'Habilitada' : 'Deshabilitada'}</p></div><div className="rounded-xl border border-secondary/10 bg-card p-4"><p className="text-xs text-text/50">Retiro en local</p><p className="mt-2 text-sm font-semibold">{formData.pickup_enabled ? 'Habilitado' : 'Deshabilitado'}</p></div></div>
        <nav aria-label="Configuración de tienda" className="mb-5 flex gap-2 overflow-x-auto border-b border-secondary/10 pb-3">{[{ id: 'general', label: 'Información general', icon: Store }, { id: 'logistics', label: 'Operaciones y pagos', icon: Truck }, { id: 'schedule', label: 'Horarios', icon: Clock }].map((tab) => { const Icon = tab.icon; const active = activeTab === tab.id; return <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)} aria-current={active ? 'page' : undefined} className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${active ? 'bg-primary text-white' : 'bg-card text-text/60 hover:bg-secondary/10'}`}><Icon className="h-4 w-4" />{tab.label}</button>; })}</nav>

        <form id="store-settings-form" onSubmit={handleSubmit} className="space-y-5">
          {activeTab === 'general' && <>
            <section className="rounded-2xl border border-secondary/10 bg-card p-5 sm:p-6"><div className="mb-5 flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Store className="h-5 w-5" /></div><div><h2 className="text-lg font-semibold">Identidad del negocio</h2><p className="text-sm text-text/50">Información que se muestra en tu catálogo.</p></div></div><div className="grid gap-4 sm:grid-cols-2"><div className="sm:col-span-2"><label htmlFor="businessName" className="mb-2 block text-sm font-medium">Nombre del negocio *</label><input id="businessName" required maxLength={100} value={formData.business_name} onChange={(e) => updateField('business_name', e.target.value)} placeholder="Nombre de tu tienda" className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div><div className="sm:col-span-2"><label htmlFor="description" className="mb-2 block text-sm font-medium">Descripción</label><textarea id="description" maxLength={500} rows={3} value={formData.description} onChange={(e) => updateField('description', e.target.value)} placeholder="Describe brevemente tu negocio" className="w-full resize-y rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div><div className="sm:col-span-2"><label htmlFor="tagline" className="mb-2 block text-sm font-medium">Eslogan</label><input id="tagline" maxLength={120} value={formData.tagline} onChange={(e) => updateField('tagline', e.target.value)} placeholder="Una frase corta para tu negocio" className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div></div></section>
            <section className="rounded-2xl border border-secondary/10 bg-card p-5 sm:p-6"><div className="mb-5 flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Phone className="h-5 w-5" /></div><div><h2 className="text-lg font-semibold">Contacto</h2><p className="text-sm text-text/50">Canales para consultas y pedidos.</p></div></div><div className="grid gap-4 sm:grid-cols-2"><div><label htmlFor="email" className="mb-2 block text-sm font-medium">Correo electrónico *</label><input id="email" required type="email" value={formData.email} onChange={(e) => updateField('email', e.target.value)} placeholder="contacto@mitienda.com" className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div><div><label htmlFor="whatsapp" className="mb-2 block text-sm font-medium">WhatsApp principal</label><input id="whatsapp" type="tel" value={formData.phone_whatsapp} onChange={(e) => updateField('phone_whatsapp', e.target.value)} placeholder="+18091234567" className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /><p className="mt-1 text-xs text-text/40">Incluye el código de país.</p></div><div><label htmlFor="secondaryPhone" className="mb-2 block text-sm font-medium">Teléfono secundario</label><input id="secondaryPhone" type="tel" value={formData.phone_secondary} onChange={(e) => updateField('phone_secondary', e.target.value)} className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div><div><label htmlFor="address" className="mb-2 block text-sm font-medium">Dirección física</label><input id="address" value={formData.address} onChange={(e) => updateField('address', e.target.value)} placeholder="Dirección del negocio" className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div><div className="sm:col-span-2"><label htmlFor="instagram" className="mb-2 block text-sm font-medium">Instagram</label><input id="instagram" type="url" value={formData.instagram_url} onChange={(e) => updateField('instagram_url', e.target.value)} placeholder="https://instagram.com/mitienda" className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div></div></section>
          </>}

          {activeTab === 'logistics' && <>
            <section className="rounded-2xl border border-secondary/10 bg-card p-5 sm:p-6"><div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-lg font-semibold">Disponibilidad de la tienda</h2><p className="mt-1 text-sm text-text/50">Control manual de apertura y cierre para el catálogo.</p></div><button type="button" onClick={() => updateField('is_open', !formData.is_open)} className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold ${formData.is_open ? 'bg-primary/10 text-primary' : 'bg-red-50 text-red-700'}`}>{formData.is_open ? <CheckCircle className="h-4 w-4" /> : <Ban className="h-4 w-4" />}{formData.is_open ? 'Tienda abierta' : 'Tienda cerrada'}</button></div></section>
            <section className="rounded-2xl border border-secondary/10 bg-card p-5 sm:p-6"><div className="mb-5"><h2 className="text-lg font-semibold">Métodos de entrega</h2><p className="mt-1 text-sm text-text/50">Activa las opciones que ofreces a tus clientes.</p></div><div className="space-y-3"><label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-secondary/10 p-4"><span className="flex items-center gap-3"><Truck className="h-5 w-5 text-primary" /><span><span className="block text-sm font-semibold">Delivery</span><span className="block text-xs text-text/50">Entrega a domicilio</span></span></span><input type="checkbox" checked={formData.delivery_enabled} onChange={(e) => updateField('delivery_enabled', e.target.checked)} className="h-5 w-5 accent-[var(--primary)]" /></label>{formData.delivery_enabled && <div className="grid gap-4 rounded-xl bg-secondary/[0.04] p-4 sm:grid-cols-2"><div><label htmlFor="deliveryCost" className="mb-2 block text-sm font-medium">Costo de envío (DOP)</label><input id="deliveryCost" type="number" min="0" step="0.01" value={formData.delivery_cost} onChange={(e) => updateField('delivery_cost', Number(e.target.value) || 0)} className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div><div><label htmlFor="minimumOrder" className="mb-2 block text-sm font-medium">Pedido mínimo (DOP)</label><input id="minimumOrder" type="number" min="0" step="0.01" value={formData.minimum_order} onChange={(e) => updateField('minimum_order', Number(e.target.value) || 0)} className="w-full rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /></div></div>}<label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-secondary/10 p-4"><span className="flex items-center gap-3"><Store className="h-5 w-5 text-primary" /><span><span className="block text-sm font-semibold">Retiro en local</span><span className="block text-xs text-text/50">El cliente recoge su pedido.</span></span></span><input type="checkbox" checked={formData.pickup_enabled} onChange={(e) => updateField('pickup_enabled', e.target.checked)} className="h-5 w-5 accent-[var(--primary)]" /></label></div></section>
            <section className="rounded-2xl border border-secondary/10 bg-card p-5 sm:p-6"><div className="mb-5"><h2 className="text-lg font-semibold">Métodos de pago</h2><p className="mt-1 text-sm text-text/50">Indica qué opciones aceptas en tu negocio.</p></div><div className="grid gap-3 sm:grid-cols-3">{[{ id: 'cash', label: 'Efectivo', detail: 'Pago al recibir', icon: DollarSign }, { id: 'transfer', label: 'Transferencia', detail: 'Transferencia bancaria', icon: CreditCard }, { id: 'card', label: 'Tarjeta', detail: 'Pago al entregar', icon: CreditCard }].map((method) => { const Icon = method.icon; return <label key={method.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition ${formData.payment_methods[method.id] ? 'border-primary/30 bg-primary/[0.04]' : 'border-secondary/10'}`}><Icon className="mt-0.5 h-5 w-5 text-primary" /><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{method.label}</span><span className="mt-1 block text-xs text-text/50">{method.detail}</span></span><input type="checkbox" checked={formData.payment_methods[method.id]} onChange={(e) => updatePayment(method.id, e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" /></label>; })}</div>{formData.payment_methods.transfer && <div className="mt-4"><label htmlFor="transferInstructions" className="mb-2 block text-sm font-medium">Instrucciones de transferencia</label><textarea id="transferInstructions" maxLength={800} rows={4} value={formData.transfer_instructions} onChange={(e) => updateField('transfer_instructions', e.target.value)} placeholder="Banco, tipo y número de cuenta, titular..." className="w-full resize-y rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none focus:border-primary" /><p className="mt-1 text-xs text-text/40">Se mostrarán en la información del pedido.</p></div>}</section>
          </>}

          {activeTab === 'schedule' && <section className="rounded-2xl border border-secondary/10 bg-card p-5 sm:p-6"><div className="mb-5"><h2 className="text-lg font-semibold">Horario de atención</h2><p className="mt-1 text-sm text-text/50">Configura los días y las horas en que recibes pedidos.</p></div><div className="space-y-2">{Object.entries(formData.schedule).map(([day, hours]) => <div key={day} className="grid gap-3 rounded-xl border border-secondary/10 p-3 sm:grid-cols-[110px_1fr] sm:items-center"><div className="flex items-center justify-between gap-3 sm:block"><span className="text-sm font-semibold">{dayLabels[day] || day}</span><label className="inline-flex items-center gap-2 text-xs text-text/55"><input type="checkbox" checked={hours.enabled} onChange={(e) => updateDay(day, { enabled: e.target.checked })} className="h-4 w-4 accent-[var(--primary)]" /> Abierto</label></div>{hours.enabled ? <div className="flex items-center gap-2"><input aria-label={`${dayLabels[day]} abre`} type="time" value={hours.open} onChange={(e) => updateDay(day, { open: e.target.value })} className="min-w-0 flex-1 rounded-lg border border-secondary/15 bg-background px-3 py-2 text-sm" /><span className="text-xs text-text/40">hasta</span><input aria-label={`${dayLabels[day]} cierra`} type="time" value={hours.close} onChange={(e) => updateDay(day, { close: e.target.value })} className="min-w-0 flex-1 rounded-lg border border-secondary/15 bg-background px-3 py-2 text-sm" /></div> : <p className="text-xs text-text/40 sm:text-right">Cerrado todo el día</p>}</div>)}</div></section>}

          <div className="flex flex-col-reverse gap-3 border-t border-secondary/10 pt-5 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs text-text/45">Los cambios se aplican al guardar.</p><button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-white shadow-sm hover:brightness-95 disabled:opacity-60">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{saving ? 'Guardando...' : 'Guardar configuración'}</button></div>
        </form>
      </div>
    </div>
  );
}
