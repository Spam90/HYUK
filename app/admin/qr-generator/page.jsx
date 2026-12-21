'use client';

import { useEffect, useMemo, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Download, QrCode, Palette, RefreshCcw, Link2, ShieldCheck, AlertCircle } from 'lucide-react';

export const dynamic = 'force-dynamic';

const DEFAULT_SLUG = 'mi-tienda';
const COLOR_PRESETS = [
  { label: 'Bosque', foreground: '#173D2D', background: '#FFFFFF' },
  { label: 'Clásico', foreground: '#111827', background: '#FFFFFF' },
  { label: 'Tierra', foreground: '#5B3427', background: '#F8F1E6' },
  { label: 'Azul', foreground: '#173B66', background: '#F5F8FC' },
];

function getLuminance(hex) {
  const value = hex.replace('#', '');
  const channels = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255).map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export default function QrGeneratorPage() {
  const [slug, setSlug] = useState(DEFAULT_SLUG);
  const [fgColor, setFgColor] = useState('#173D2D');
  const [bgColor, setBgColor] = useState('#FFFFFF');
  const [size, setSize] = useState(280);
  const [storeUrl, setStoreUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const loadStore = async () => {
      try {
        const { createClient } = await import('@/lib/supabase/client');
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        let storeSlug = DEFAULT_SLUG;
        if (user) {
          const { data: profile, error } = await supabase.from('profiles').select('slug').eq('id', user.id).maybeSingle();
          if (error) throw error;
          storeSlug = profile?.slug || DEFAULT_SLUG;
        }
        if (cancelled) return;
        setSlug(storeSlug);
        setStoreUrl(`https://${storeSlug}.hyuk.app`);
      } catch (error) {
        if (cancelled) return;
        setLoadError(error.message || 'No se pudo cargar la dirección de tu tienda.');
        setStoreUrl(`https://${DEFAULT_SLUG}.hyuk.app`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadStore();
    return () => { cancelled = true; };
  }, []);

  const contrastRatio = useMemo(() => {
    const first = getLuminance(fgColor);
    const second = getLuminance(bgColor);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  }, [fgColor, bgColor]);
  const validUrl = isValidHttpUrl(storeUrl.trim());

  const handleDownload = () => {
    if (!validUrl) return;
    const canvas = document.getElementById('qr-canvas-hi');
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `qr-${slug}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  if (loading) return <div className="min-h-screen bg-background px-5 py-10"><div className="mx-auto max-w-5xl animate-pulse space-y-5"><div className="h-9 w-64 rounded-lg bg-secondary/10" /><div className="h-[420px] rounded-2xl bg-secondary/10" /></div></div>;

  return (
    <div className="min-h-screen bg-background text-text">
      <div className="mx-auto max-w-5xl px-4 py-7 sm:px-6 lg:px-8">
        <header className="mb-8 border-b border-secondary/10 pb-6"><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-primary/15 bg-primary/5 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary"><QrCode className="h-3.5 w-3.5" /> Herramienta de difusión</div><h1 className="text-3xl font-semibold tracking-tight">Generador de códigos QR</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-text/55">Crea un código para que tus clientes abran directamente el catálogo de tu tienda.</p></header>
        {loadError && <div role="alert" className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{loadError}</div>}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          <section className="space-y-5 rounded-2xl border border-secondary/10 bg-card p-5 shadow-sm sm:p-6">
            <div><div className="mb-3 flex items-center gap-2"><Link2 className="h-4 w-4 text-primary" /><h2 className="text-base font-semibold">Destino del código</h2></div><label htmlFor="catalogUrl" className="mb-2 block text-sm font-medium">URL del catálogo</label><div className="flex gap-2"><input id="catalogUrl" type="url" inputMode="url" value={storeUrl} onChange={(e) => setStoreUrl(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-secondary/15 bg-background px-3 py-3 text-sm outline-none focus:border-primary" /><button type="button" onClick={() => setStoreUrl(`https://${slug}.hyuk.app`)} title="Restablecer dirección de la tienda" className="rounded-xl border border-secondary/15 px-3 text-text/55 hover:bg-secondary/5"><RefreshCcw className="h-4 w-4" /></button></div>{!validUrl && <p className="mt-2 text-xs text-red-600">Introduce una URL válida que comience con http:// o https://.</p>}</div>

            <div className="border-t border-secondary/10 pt-5"><div className="mb-3 flex items-center gap-2"><Palette className="h-4 w-4 text-primary" /><h2 className="text-base font-semibold">Estilo del código</h2></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{COLOR_PRESETS.map((preset) => <button type="button" key={preset.label} onClick={() => { setFgColor(preset.foreground); setBgColor(preset.background); }} className={`rounded-xl border px-3 py-3 text-left text-xs font-semibold transition ${fgColor === preset.foreground && bgColor === preset.background ? 'border-primary bg-primary/5' : 'border-secondary/10 hover:border-primary/30'}`}><span className="mb-2 flex h-7 items-center gap-1 rounded-md p-1" style={{ backgroundColor: preset.background }}><span className="h-full w-1/2 rounded-sm" style={{ backgroundColor: preset.foreground }} /><span className="h-full w-1/3 rounded-sm border" style={{ borderColor: preset.foreground }} /></span>{preset.label}</button>)}</div><div className="mt-4 grid grid-cols-2 gap-3"><label className="rounded-xl border border-secondary/10 p-3"><span className="mb-2 block text-xs text-text/50">Color del QR</span><input aria-label="Color del QR" type="color" value={fgColor} onChange={(e) => setFgColor(e.target.value)} className="h-10 w-full cursor-pointer rounded-lg border-0 bg-transparent" /></label><label className="rounded-xl border border-secondary/10 p-3"><span className="mb-2 block text-xs text-text/50">Color de fondo</span><input aria-label="Color de fondo" type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="h-10 w-full cursor-pointer rounded-lg border-0 bg-transparent" /></label></div>{contrastRatio < 4.5 && <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />El contraste es bajo. Usa colores más diferentes para facilitar el escaneo.</p>}</div>

            <div className="border-t border-secondary/10 pt-5"><div className="mb-2 flex items-center justify-between"><label htmlFor="qrSize" className="text-sm font-medium">Tamaño de vista previa</label><span className="text-xs tabular-nums text-text/50">{size} px</span></div><input id="qrSize" type="range" min="160" max="440" step="16" value={size} onChange={(e) => setSize(Number(e.target.value))} className="w-full accent-[var(--primary)]" /><div className="mt-1 flex justify-between text-[11px] text-text/40"><span>160 px</span><span>440 px</span></div></div>
          </section>

          <aside className="rounded-2xl border border-secondary/10 bg-card p-5 shadow-sm sm:p-6"><div className="mb-4"><p className="text-xs font-semibold uppercase tracking-wider text-primary">Vista previa</p><h2 className="mt-1 text-base font-semibold">Tu código QR</h2><p className="mt-1 text-xs text-text/50">Escanea con la cámara de un teléfono.</p></div><div className="flex min-h-[300px] items-center justify-center rounded-xl border border-secondary/10 bg-secondary/[0.035] p-4"><div className="max-w-full rounded-xl border border-secondary/10 bg-white p-3 shadow-sm">{validUrl ? <QRCodeCanvas id="qr-canvas" value={storeUrl.trim()} size={size} fgColor={fgColor} bgColor={bgColor} level="H" includeMargin /> : <div className="flex h-64 w-64 items-center justify-center px-6 text-center text-xs text-gray-500">Introduce una URL válida para generar el código.</div>}</div></div><div className="mt-4 flex items-start gap-2 rounded-xl bg-primary/[0.045] p-3"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p className="text-xs leading-5 text-text/55">El archivo se descarga en PNG de alta resolución (1024 × 1024 px), independientemente del tamaño de vista previa.</p></div><button type="button" onClick={handleDownload} disabled={!validUrl || contrastRatio < 2} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"><Download className="h-4 w-4" /> Descargar PNG</button></aside>
        </div>
        {validUrl && <div className="hidden" aria-hidden="true"><QRCodeCanvas id="qr-canvas-hi" value={storeUrl.trim()} size={1024} fgColor={fgColor} bgColor={bgColor} level="H" includeMargin /></div>}
      </div>
    </div>
  );
}
