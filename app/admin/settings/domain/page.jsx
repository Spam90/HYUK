'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Globe, Search, Check, X, Info, Link2, Loader2, ArrowUpRight, ShieldCheck } from 'lucide-react';

export const dynamic = 'force-dynamic';

const DOMAIN_SUFFIXES = ['com', 'com.do', 'do', 'net', 'store', 'shop'];

function normalizeDomain(value) {
  return value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].replace(/\.$/, '');
}

function isValidDomain(domain) {
  if (domain.length > 253) return false;
  return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain);
}

function getDomainSuggestions(domain) {
  const base = domain.replace(/\.[^.]+$/, '');
  return DOMAIN_SUFFIXES.map((suffix) => `${base}.${suffix}`).filter((suggestion) => suggestion !== domain);
}

export default function DomainPage() {
  const [domainInput, setDomainInput] = useState('');
  const [availability, setAvailability] = useState(null);
  const [selectedDomain, setSelectedDomain] = useState(null);
  const [currentDomain, setCurrentDomain] = useState(null);
  const [supabase, setSupabase] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    import('@/lib/supabase/client').then(({ createClient }) => setSupabase(createClient())).catch(() => {
      setLoadError('No se pudo inicializar la conexión. Recarga la página.');
      setLoading(false);
    });
  }, []);

  const loadDomain = useCallback(async () => {
    if (!supabase) return;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Debes iniciar sesión para administrar el dominio.');
      const { data, error } = await supabase.from('profiles').select('settings').eq('id', user.id).maybeSingle();
      if (error) throw error;
      const savedDomain = data?.settings?.domain;
      if (typeof savedDomain === 'string' && savedDomain) setCurrentDomain(savedDomain);
    } catch (error) {
      console.error('Error loading custom domain:', error);
      setLoadError(error.message || 'No se pudo cargar el dominio guardado.');
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    loadDomain();
  }, [loadDomain]);

  const handleCheckDomain = () => {
    const domain = normalizeDomain(domainInput);
    setDomainInput(domain);
    setSaveSuccess(false);
    setSaveError(null);
    if (!isValidDomain(domain)) {
      setAvailability({ domain, valid: false, suggestions: [] });
      return;
    }
    setAvailability({ domain, valid: true, suggestions: getDomainSuggestions(domain) });
  };

  const handleSelectDomain = (domain) => {
    setSelectedDomain(domain);
    setSaveSuccess(false);
    setSaveError(null);
  };

  const handleSaveDomain = async () => {
    if (!selectedDomain || !supabase) return;
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(false);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Debes iniciar sesión.');
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('settings')
        .eq('id', user.id)
        .single();
      if (profileError) throw profileError;
      const { error } = await supabase
        .from('profiles')
        .update({ settings: { ...(profile?.settings || {}), domain: selectedDomain } })
        .eq('id', user.id);
      if (error) throw error;
      setCurrentDomain(selectedDomain);
      setSaveSuccess(true);
    } catch (error) {
      console.error('Error saving domain:', error);
      setSaveError(error.message || 'No se pudo guardar el dominio.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="min-h-screen bg-background px-5 py-10"><div className="mx-auto max-w-4xl animate-pulse space-y-5"><div className="h-9 w-64 rounded-lg bg-secondary/10" /><div className="h-48 rounded-2xl bg-secondary/10" /><div className="h-32 rounded-2xl bg-secondary/10" /></div></div>;

  return (
    <div className="min-h-screen bg-background text-text">
      <div className="mx-auto max-w-4xl px-4 py-7 sm:px-6 lg:px-8">
        <header className="mb-8 border-b border-secondary/10 pb-6"><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-primary/15 bg-primary/5 px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-primary"><Globe className="h-3.5 w-3.5" /> Presencia de marca</div><h1 className="text-3xl font-semibold tracking-tight">Dominio personalizado</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-text/55">Guarda el dominio que quieres utilizar para tu tienda y prepara su conexión.</p></header>

        {loadError && <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{loadError}</div>}

        <section className="mb-5 rounded-2xl border border-secondary/10 bg-card p-5 sm:p-6"><div className="mb-5 flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Globe className="h-5 w-5" /></div><div><h2 className="text-lg font-semibold">Dominio preferido</h2><p className="text-sm text-text/50">Escribe un dominio para validar su formato.</p></div></div><form onSubmit={(event) => { event.preventDefault(); handleCheckDomain(); }} className="flex flex-col gap-2 sm:flex-row"><input type="text" value={domainInput} onChange={(e) => setDomainInput(e.target.value)} placeholder="mitienda.com.do" autoCapitalize="none" autoCorrect="off" spellCheck={false} className="min-w-0 flex-1 rounded-xl border border-secondary/15 bg-background px-4 py-3 text-sm outline-none transition focus:border-primary" /><button type="submit" disabled={!domainInput.trim()} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white transition hover:brightness-95 disabled:opacity-50"><Search className="h-4 w-4" /> Validar formato</button></form><p className="mt-3 text-xs leading-5 text-text/45">Acepta dominios como tienda.com, tienda.com.do o tienda.do. Esta comprobación no consulta registradores ni confirma disponibilidad.</p></section>

        {availability && <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mb-5 rounded-2xl border border-secondary/10 bg-card p-5 sm:p-6"><div className="flex items-start gap-3">{availability.valid ? <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Check className="h-5 w-5" /></div> : <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600"><X className="h-5 w-5" /></div>}<div className="min-w-0 flex-1"><h3 className="font-semibold">{availability.valid ? 'Formato válido' : 'Formato no válido'}</h3><p className="mt-1 break-all text-sm text-text/60">{availability.domain || 'Introduce un nombre de dominio completo.'}</p><p className="mt-2 text-xs leading-5 text-text/45">{availability.valid ? 'El nombre tiene una estructura válida. Aún debes comprobarlo con un registrador para saber si puedes comprarlo.' : 'Usa un nombre con extensión, sin espacios ni caracteres especiales.'}</p>{availability.valid && <button type="button" onClick={() => handleSelectDomain(availability.domain)} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white">Seleccionar este dominio <ArrowUpRight className="h-4 w-4" /></button>}</div></div>{availability.valid && <div className="mt-5 border-t border-secondary/10 pt-4"><p className="mb-3 text-xs font-semibold uppercase tracking-wider text-text/45">Otras variantes de nombre</p><div className="flex flex-wrap gap-2">{availability.suggestions.map((suggestion) => <button type="button" key={suggestion} onClick={() => { setDomainInput(suggestion); setAvailability(null); }} className="rounded-lg border border-secondary/15 px-3 py-2 text-xs font-medium text-text/65 transition hover:border-primary/30 hover:bg-primary/5">{suggestion}</button>)}</div><p className="mt-2 text-xs text-text/40">Las variantes tampoco están verificadas.</p></div>}</motion.section>}

        {selectedDomain && <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mb-5 rounded-2xl border border-primary/20 bg-card p-5 sm:p-6"><div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Selección actual</p><h3 className="mt-1 break-all text-xl font-semibold">{selectedDomain}</h3><p className="mt-1 text-xs text-text/50">Se guardará como preferencia de dominio, no se registrará ni conectará automáticamente.</p></div><button type="button" onClick={() => setSelectedDomain(null)} className="self-start rounded-lg p-2 text-text/45 hover:bg-secondary/10" aria-label="Quitar selección"><X className="h-4 w-4" /></button></div>{saveError && <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{saveError}</div>}{saveSuccess && <div className="mt-4 flex items-center gap-2 rounded-xl border border-primary/15 bg-primary/5 px-4 py-3 text-sm text-primary"><Check className="h-4 w-4" /> Preferencia de dominio guardada.</div>}<button type="button" onClick={handleSaveDomain} disabled={saving} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white transition hover:brightness-95 disabled:opacity-60">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}{saving ? 'Guardando...' : 'Guardar preferencia'}</button></motion.section>}

        {currentDomain && <section className="mb-5 rounded-2xl border border-secondary/10 bg-card p-5"><div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 text-primary" /><div><p className="text-xs font-semibold uppercase tracking-wider text-text/45">Preferencia guardada</p><p className="mt-1 break-all font-semibold">{currentDomain}</p><p className="mt-1 text-xs text-text/50">Este valor está guardado en la configuración. No confirma registro ni conexión DNS.</p></div></div></section>}

        <aside className="rounded-2xl border border-secondary/10 bg-secondary/[0.035] p-5 sm:p-6"><div className="mb-3 flex items-center gap-2"><Info className="h-5 w-5 text-primary" /><h3 className="font-semibold">Qué falta para conectar el dominio</h3></div><ol className="space-y-2 pl-5 text-sm leading-6 text-text/60"><li className="list-decimal">Comprar el dominio con un registrador.</li><li className="list-decimal">Añadir el dominio al proyecto de hosting de HYUK.</li><li className="list-decimal">Configurar los registros DNS que indique el proveedor.</li><li className="list-decimal">Esperar la propagación y verificar el certificado HTTPS.</li></ol></aside>
      </div>
    </div>
  );
}
