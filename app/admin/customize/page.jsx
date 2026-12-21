'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Palette, LayoutGrid, Image as ImageIcon, MessageCircle, Save, RotateCcw, Check, Smartphone, Loader2, Sparkles, Instagram } from 'lucide-react';
import ThemeProvider, { useTheme } from '@/components/theme/ThemeProvider';
import { CartProvider } from '@/context/CartContext';
import { DEFAULT_SETTINGS } from '@/lib/theme/defaults';
import { createClient } from '@/lib/supabase/client';
import ColorControls from '@/components/admin/controls/ColorControls';
import LayoutControls from '@/components/admin/controls/LayoutControls';
import BannerControls from '@/components/admin/controls/BannerControls';
import WhatsAppControls from '@/components/admin/controls/WhatsAppControls';
import AiCustomizePanel from '@/components/admin/controls/AiCustomizePanel';
import SocialControls from '@/components/admin/controls/SocialControls';
import PhonePreview from '@/components/admin/PhonePreview';
import { getDbStatus } from '@/lib/db-status';

// Tabs de configuración
const TABS = [
  { id: 'ai', label: 'Personalizar con IA', icon: Sparkles },
  { id: 'colors', label: 'Colores y Estilo', icon: Palette },
  { id: 'layout', label: 'Layout y Retícula', icon: LayoutGrid },
  { id: 'banner', label: 'Banners y Header', icon: ImageIcon },
  { id: 'whatsapp', label: 'WhatsApp & Checkout', icon: MessageCircle },
  { id: 'social', label: 'Redes Sociales', icon: Instagram },
];

function CustomizePanel() {
  const { settings, updateSettings, resetSettings, updateFullSettings } = useTheme();
  const [activeTab, setActiveTab] = useState('colors');
  const [isSaving, setIsSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [socialLinks, setSocialLinks] = useState({ instagram: '', tiktok: '' });
  const [showMobilePreview, setShowMobilePreview] = useState(false);
  
  // Lazy load Supabase client to avoid build errors
  const [supabase, setSupabase] = useState(null);
  
  useEffect(() => {
    import('@/lib/supabase/client').then(({ createClient }) => {
      setSupabase(createClient());
    });
  }, []);

  // Cargar settings desde Supabase al montar
  const loadSettings = useCallback(async () => {
    if (!supabase) return;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setError('No hay sesión activa');
        return;
      }

      // Solo pedimos columnas que existen (evita 400 si social_links no está creada)
      const db = await getDbStatus();
      const cols = db.socialLinks ? 'settings, social_links' : 'settings';
      const { data, error: fetchError } = await supabase
        .from('profiles')
        .select(cols)
        .eq('id', user.id)
        .maybeSingle();

      if (fetchError) throw fetchError;
      if (data?.settings) updateFullSettings(data.settings);
      if (data?.social_links) {
        setSocialLinks({
          instagram: typeof data.social_links.instagram === 'string' ? data.social_links.instagram : '',
          tiktok: typeof data.social_links.tiktok === 'string' ? data.social_links.tiktok : '',
        });
      }
      if (!data?.settings) {
        const { error: insertError } = await supabase
          .from('profiles')
          .insert({ id: user.id, settings: DEFAULT_SETTINGS });
        if (insertError) console.error('Error creating profile:', insertError);
      }
    } catch (err) {
      console.error('Error cargando settings:', err);
      setError(err?.message || 'Error al cargar la configuración');
    } finally {
      setIsLoading(false);
    }
  }, [supabase, updateFullSettings]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  // Guardar cambios en Supabase
  const handleSave = async () => {
    setIsSaving(true);
    setError(null);

    try {
      if (!supabase) {
        throw new Error('Cliente de Supabase no inicializado');
      }
      const { data: { user } } = await supabase.auth.getUser();

      if (!user) {
        throw new Error('No hay sesión activa');
      }

      // Guardar enlaces de redes sociales (solo si la columna social_links existe)
      const db = await getDbStatus();
      if (db.socialLinks) {
        const { error: socialError } = await supabase
          .from('profiles')
          .update({ social_links: socialLinks })
          .eq('id', user.id);
        if (socialError) {
          console.warn('[Customize] No se pudieron guardar redes sociales:', socialError?.message);
        }
      }

      const { data, error: updateError } = await supabase
        .from('profiles')
        .upsert({ id: user.id, settings })
        .select()
        .single();

      if (updateError) {
        console.error('Error saving settings:', updateError);
        // PROMPT 13: mensaje seguro (el detalle técnico queda en el log).
        alert('No se pudo guardar la personalización. Verifica los datos e intenta de nuevo.');
        return;
      }

      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 3000);
      console.log('Settings saved successfully:', data);
    } catch (err) {
      console.error('Error saving settings:', err);
      const errorMessage = 'No se pudo guardar la configuración. Intenta de nuevo.';
      setError(errorMessage);
      alert(`Error: ${errorMessage}`);
    } finally {
      setIsSaving(false);
    }
  };

  // Renderizar controles según tab activo
  const renderControls = () => {
        switch (activeTab) {
      case 'ai':
        return (
          <AiCustomizePanel
            settings={settings}
            updateSettings={updateSettings}
            updateFullSettings={updateFullSettings}
          />
        );
      case 'colors':
        return <ColorControls settings={settings} updateSettings={updateSettings} />;
      case 'layout':
        return <LayoutControls settings={settings} updateSettings={updateSettings} />;
      case 'banner':
        return <BannerControls settings={settings} updateSettings={updateSettings} />;
      case 'whatsapp':
        return <WhatsAppControls settings={settings} updateSettings={updateSettings} />;
      case 'social':
        return <SocialControls social={socialLinks} onChange={setSocialLinks} />;
      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-background text-text">
      <header className="border-b border-secondary/10 bg-card/95">
        <div className="mx-auto flex max-w-[1500px] flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-primary/15 bg-primary/5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.15em] text-primary"><Palette className="h-3.5 w-3.5" /> Estudio de diseño</div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Personaliza tu catálogo</h1>
            <p className="mt-1 text-sm text-text/55">Ajusta la identidad visual y revisa el resultado antes de publicarlo.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={resetSettings} disabled={isLoading || isSaving} className="inline-flex items-center gap-2 rounded-xl border border-secondary/15 px-4 py-2.5 text-sm font-medium text-text/65 transition hover:bg-secondary/5 disabled:opacity-50"><RotateCcw className="h-4 w-4" /> Restablecer</button>
            <motion.button whileTap={{ scale: 0.97 }} onClick={handleSave} disabled={isSaving || isLoading} className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50" style={{ backgroundColor: isSaved ? '#25845A' : settings.theme.primaryColor }}>
              {isSaved ? <Check className="h-4 w-4" /> : isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {isSaved ? 'Cambios guardados' : isSaving ? 'Guardando...' : 'Guardar cambios'}
            </motion.button>
          </div>
        </div>
      </header>

      {error && <div role="alert" className="mx-auto mt-4 max-w-[1500px] px-4 sm:px-6 lg:px-8"><div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{typeof error === 'object' ? JSON.stringify(error) : error}</div></div>}

      {isLoading ? <div className="mx-auto max-w-[1500px] animate-pulse space-y-5 px-4 py-8 sm:px-6 lg:px-8"><div className="h-7 w-56 rounded-lg bg-secondary/10" /><div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_420px]"><div className="h-[560px] rounded-2xl bg-secondary/10" /><div className="h-[560px] rounded-2xl bg-secondary/10" /></div></div> : <main className="mx-auto grid max-w-[1500px] gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)] lg:gap-8 lg:px-8 lg:py-8">
        <section className="min-w-0 overflow-hidden rounded-2xl border border-secondary/10 bg-card shadow-sm">
          <div className="border-b border-secondary/10 px-5 py-4 sm:px-6"><div className="flex items-center justify-between gap-3"><div><h2 className="text-base font-semibold">Herramientas de personalización</h2><p className="mt-1 text-xs text-text/50">Selecciona una categoría para editar sus opciones.</p></div><span className="hidden rounded-full bg-secondary/10 px-3 py-1 text-[11px] font-medium text-text/50 sm:inline-flex">6 secciones</span></div></div>
          <nav aria-label="Secciones de personalización" className="flex gap-1 overflow-x-auto border-b border-secondary/10 bg-secondary/[0.025] px-3 py-2 sm:flex-wrap sm:gap-2 sm:px-4">
            {TABS.map((tab) => { const Icon = tab.icon; const isActive = activeTab === tab.id; return <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)} aria-current={isActive ? 'page' : undefined} className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition sm:text-sm ${isActive ? 'bg-primary text-white shadow-sm' : 'text-text/55 hover:bg-secondary/10 hover:text-text'}`}><Icon className="h-4 w-4" />{tab.label}</button>; })}
          </nav>
          <div className="min-h-[480px] p-4 sm:p-6">
            <AnimatePresence mode="wait"><motion.div key={activeTab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.16 }}>{renderControls()}</motion.div></AnimatePresence>
          </div>
          <div className="flex items-start gap-3 border-t border-secondary/10 bg-secondary/[0.025] px-5 py-4 sm:px-6"><Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p className="text-xs leading-5 text-text/50">Los cambios se reflejan en la vista previa mientras editas. Recuerda guardar para conservarlos en tu tienda.</p></div>
        </section>

        <aside className="hidden min-w-0 lg:block"><div className="sticky top-6 rounded-2xl border border-secondary/10 bg-card p-5 shadow-sm"><div className="mb-4 flex items-center justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">Previsualización</p><h2 className="mt-1 text-base font-semibold">Así se verá tu tienda</h2></div><span className="inline-flex items-center gap-1.5 rounded-full bg-secondary/10 px-2.5 py-1 text-[11px] font-medium text-text/55"><Smartphone className="h-3.5 w-3.5" /> Móvil</span></div><div className="flex justify-center rounded-xl bg-secondary/[0.045] px-3 py-5"><PhonePreview settings={settings} /></div><p className="mt-4 text-center text-xs text-text/45">Vista de referencia · Los datos de productos son ilustrativos.</p></div></aside>

        <section className="lg:hidden"><button type="button" onClick={() => setShowMobilePreview((value) => !value)} aria-expanded={showMobilePreview} className="flex w-full items-center justify-between rounded-xl border border-secondary/10 bg-card px-4 py-3 text-sm font-semibold"><span className="inline-flex items-center gap-2"><Smartphone className="h-4 w-4 text-primary" /> Vista previa del catálogo</span><span className="text-xs font-medium text-primary">{showMobilePreview ? 'Ocultar' : 'Mostrar'}</span></button>{showMobilePreview && <div className="mt-3 rounded-2xl border border-secondary/10 bg-card p-4"><div className="flex justify-center rounded-xl bg-secondary/[0.045] px-2 py-5"><PhonePreview settings={settings} /></div><p className="mt-3 text-center text-xs text-text/45">Vista de referencia · Los datos de productos son ilustrativos.</p></div>}</section>
      </main>}
    </div>
  );
}

export const dynamic = 'force-dynamic';

export default function CustomizePage() {
  return (
    <ThemeProvider initialSettings={DEFAULT_SETTINGS}>
      <CartProvider>
        <CustomizePanel />
      </CartProvider>
    </ThemeProvider>
  );
}
