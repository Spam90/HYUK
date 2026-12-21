'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Download, Image as ImageIcon, Loader2, Sparkles, Store, QrCode, AlertCircle } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default function FlyerMakerPage() {
  const canvasRef = useRef(null);
  const [products, setProducts] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [storeUrl, setStoreUrl] = useState('');
  const [slug, setSlug] = useState('mi-tienda');
  const [storeName, setStoreName] = useState('Mi Tienda');
  const [loading, setLoading] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const { createClient } = await import('@/lib/supabase/client');
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error('Inicia sesión para crear un flyer de tu tienda.');
        const [profileResult, productResponse] = await Promise.all([
          supabase.from('profiles').select('slug, business_name').eq('id', user.id).maybeSingle(),
          fetch('/api/store-data?type=products'),
        ]);
        if (profileResult.error) throw profileResult.error;
        const productResult = await productResponse.json().catch(() => ({}));
        if (!productResponse.ok) throw new Error(productResult.error || 'No se pudieron cargar los productos.');
        if (cancelled) return;
        const profile = profileResult.data || {};
        const storeSlug = profile.slug || 'mi-tienda';
        const productList = Array.isArray(productResult.data) ? productResult.data : [];
        setSlug(storeSlug);
        setStoreName(profile.business_name || 'Mi Tienda');
        setStoreUrl(`https://${storeSlug}.hyuk.app`);
        setProducts(productList);
        if (productList.length) setSelectedId(productList[0].id);
      } catch (error) {
        if (!cancelled) setLoadError(error.message || 'No se pudo preparar el generador.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, []);

  const selected = products.find((product) => product.id === selectedId);

  const drawFlyer = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas || !selected) return false;
    setRendering(true);
    try {
      const width = 1080;
      const height = 1920;
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No se pudo preparar el lienzo.');

      const background = context.createLinearGradient(0, 0, width, height);
      background.addColorStop(0, '#10251D');
      background.addColorStop(0.58, '#244B38');
      background.addColorStop(1, '#53765C');
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);

      context.strokeStyle = 'rgba(255,255,255,0.08)';
      context.lineWidth = 2;
      for (let index = 0; index < 7; index += 1) {
        context.beginPath();
        context.arc(width + 70, 80, 180 + index * 85, 0, Math.PI * 2);
        context.stroke();
      }

      context.textAlign = 'center';
      context.fillStyle = '#F4F2E9';
      context.font = '600 48px system-ui, sans-serif';
      context.fillText(String(storeName).toUpperCase().slice(0, 28), width / 2, 135);
      context.fillStyle = '#D8E4D7';
      context.font = '500 23px system-ui, sans-serif';
      context.fillText('ENCUENTRA TU PRÓXIMO FAVORITO', width / 2, 205);

      context.fillStyle = 'rgba(245,242,232,0.10)';
      context.beginPath();
      context.arc(width / 2, 760, 430, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = 'rgba(245,242,232,0.35)';
      context.lineWidth = 3;
      context.beginPath();
      context.arc(width / 2, 760, 430, 0, Math.PI * 2);
      context.stroke();

      let image = null;
      if (selected.image_url) {
        image = new window.Image();
        image.crossOrigin = 'anonymous';
        await new Promise((resolve) => {
          image.onload = resolve;
          image.onerror = resolve;
          image.src = selected.image_url;
        });
      }
      context.save();
      context.beginPath();
      context.arc(width / 2, 760, 390, 0, Math.PI * 2);
      context.clip();
      if (image?.naturalWidth) {
        const ratio = Math.max(780 / image.naturalWidth, 780 / image.naturalHeight);
        const drawWidth = image.naturalWidth * ratio;
        const drawHeight = image.naturalHeight * ratio;
        context.drawImage(image, (width - drawWidth) / 2, 760 - drawHeight / 2, drawWidth, drawHeight);
      } else {
        context.fillStyle = '#E7E9DF';
        context.fillRect(width / 2 - 390, 370, 780, 780);
        context.fillStyle = '#315440';
        context.font = '180px system-ui, sans-serif';
        context.fillText('✦', width / 2, 825);
      }
      context.restore();

      const nameWords = String(selected.name || 'Producto').trim().split(/\s+/);
      const lines = [];
      let line = '';
      context.font = '650 66px system-ui, sans-serif';
      for (const word of nameWords) {
        const next = line ? `${line} ${word}` : word;
        if (context.measureText(next).width > 900 && line) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      if (line) lines.push(line);
      context.fillStyle = '#F7F4EA';
      lines.slice(0, 2).forEach((value, index) => context.fillText(value, width / 2, 1300 + index * 82));

      context.fillStyle = '#E0B979';
      context.font = '700 116px system-ui, sans-serif';
      const price = Number(selected.price || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      context.fillText(`$${price}`, width / 2, 1510);

      const qrCanvas = document.getElementById('flyer-qr');
      if (qrCanvas) {
        context.fillStyle = '#F7F4EA';
        context.beginPath();
        context.roundRect(width / 2 - 150, 1580, 300, 300, 26);
        context.fill();
        context.drawImage(qrCanvas, width / 2 - 132, 1598, 264, 264);
      }
      context.fillStyle = '#F7F4EA';
      context.font = '600 25px system-ui, sans-serif';
      context.fillText('ESCANEA Y EXPLORA EL CATÁLOGO', width / 2, 1870);
      return true;
    } catch (error) {
      console.error('Error rendering flyer:', error);
      setLoadError(error.message || 'No se pudo generar la vista previa.');
      return false;
    } finally {
      setRendering(false);
    }
  }, [selected, storeName]);

  useEffect(() => {
    if (selected && storeUrl) drawFlyer();
  }, [drawFlyer, selected, storeUrl]);

  const handleDownload = async () => {
    const rendered = await drawFlyer();
    if (!rendered || !canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `flyer-${slug}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  if (loading) return <div className="min-h-screen bg-background px-5 py-10"><div className="mx-auto max-w-5xl animate-pulse space-y-5"><div className="h-9 w-64 rounded-lg bg-secondary/10" /><div className="h-[520px] rounded-2xl bg-secondary/10" /></div></div>;

  return (
    <div className="min-h-screen bg-background text-text">
      <div className="mx-auto max-w-6xl px-4 py-7 sm:px-6 lg:px-8">
        <header className="mb-8 border-b border-secondary/10 pb-6"><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-primary/15 bg-primary/5 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary"><Sparkles className="h-3.5 w-3.5" /> Material promocional</div><h1 className="text-3xl font-semibold tracking-tight">Creador de flyers</h1><p className="mt-2 text-sm text-text/55">Diseña una pieza vertical con un producto de tu catálogo y un QR directo a tu tienda.</p></header>
        {loadError && <div role="alert" className="mb-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{loadError}</div>}
        {products.length === 0 ? <div className="rounded-2xl border border-dashed border-secondary/20 bg-card px-6 py-16 text-center"><div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><ImageIcon className="h-6 w-6" /></div><h2 className="text-lg font-semibold">No hay productos para destacar</h2><p className="mx-auto mt-2 max-w-md text-sm text-text/50">Añade productos al catálogo para generar un flyer con su nombre, precio e imagen.</p></div> : <div className="grid gap-6 lg:grid-cols-[minmax(280px,360px)_1fr] lg:items-start">
          <section className="rounded-2xl border border-secondary/10 bg-card p-5 shadow-sm"><div className="mb-5 flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Store className="h-5 w-5" /></div><div><h2 className="font-semibold">Contenido del flyer</h2><p className="text-xs text-text/50">Elige el producto que aparecerá.</p></div></div><label htmlFor="flyerProduct" className="mb-2 block text-sm font-medium">Producto</label><select id="flyerProduct" value={selectedId} onChange={(e) => setSelectedId(e.target.value)} className="w-full rounded-xl border border-secondary/15 bg-background px-3 py-3 text-sm outline-none focus:border-primary"><option value="">Seleccionar producto...</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select>{selected && <div className="mt-4 rounded-xl border border-secondary/10 bg-secondary/[0.025] p-3"><p className="text-xs text-text/45">Vista del producto</p><p className="mt-1 font-semibold">{selected.name}</p><p className="mt-1 text-sm text-primary">${Number(selected.price || 0).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</p></div>}<div className="mt-5 rounded-xl bg-secondary/[0.04] p-4"><div className="flex items-center gap-2 text-sm font-semibold"><QrCode className="h-4 w-4 text-primary" /> Código QR incluido</div><p className="mt-1 break-all text-xs leading-5 text-text/50">{storeUrl}</p></div><button type="button" onClick={handleDownload} disabled={!selected || rendering} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 disabled:opacity-50">{rendering ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}{rendering ? 'Preparando flyer...' : 'Descargar PNG · 1080 × 1920'}</button><p className="mt-3 text-center text-xs text-text/40">Formato vertical para Stories y estados.</p></section>
          <section className="rounded-2xl border border-secondary/10 bg-card p-5 shadow-sm"><div className="mb-4 flex items-center justify-between"><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Vista previa</p><h2 className="mt-1 font-semibold">Resultado final</h2></div><span className="rounded-full bg-secondary/10 px-3 py-1 text-[11px] font-medium text-text/50">9:16</span></div><div className="flex justify-center rounded-xl bg-secondary/[0.045] p-4 sm:p-6"><canvas ref={canvasRef} aria-label="Vista previa del flyer" className="h-auto w-full max-w-[360px] rounded-xl border border-secondary/10 shadow-xl" style={{ aspectRatio: '9 / 16' }} /></div></section>
        </div>}
        <div className="hidden"><QRCodeCanvas id="flyer-qr" value={storeUrl || `https://${slug}.hyuk.app`} size={260} level="H" /></div>
      </div>
    </div>
  );
}
