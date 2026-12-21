'use client';
import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import Image from 'next/image';
import { Image as ImageIcon, Scan, Check, Trash2, Plus, Save, Loader2, X, AlertCircle, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function AiImporterPage() {
  const router = useRouter();
  const [imagePreview, setImagePreview] = useState(null);
  const [imageFile, setImageFile] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState(null);
  const [extractedData, setExtractedData] = useState(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState(null);
  const [importSuccess, setImportSuccess] = useState(false);
  const [hasPartialImport, setHasPartialImport] = useState(false);
  const [supabase, setSupabase] = useState(null);

  useEffect(() => {
    const loadSupabase = async () => {
      try {
        const { createClient } = await import('@/lib/supabase/client');
        setSupabase(createClient());
      } catch (err) {
        console.error('Error loading supabase:', err);
      }
    };
    loadSupabase();
  }, []);

  const handleFileSelect = (file) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setScanError('Solo se admiten imágenes PNG, JPG o WEBP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setScanError('La imagen supera el límite de 5 MB.');
      return;
    }
    setImageFile(file);
    setScanError(null);
    setExtractedData(null);
    setImportSuccess(false);
    setHasPartialImport(false);
    const reader = new FileReader();
    reader.onload = (event) => {
      setImagePreview(event.target.result);
    };
    reader.readAsDataURL(file);
  };

  // Drag & drop
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer?.files?.[0];
    handleFileSelect(file);
  };

  const handleImageUpload = (e) => {
    handleFileSelect(e.target.files?.[0]);
  };

  const handleScanMenu = async () => {
    if (!imageFile) return;
    setIsScanning(true);
    setScanError(null);
    const reader = new FileReader();
    reader.onerror = () => {
      setScanError('No se pudo leer el archivo. Intenta cargarlo de nuevo.');
      setIsScanning(false);
    };
    reader.onload = async () => {
      const imageBase64 = reader.result;
      try {
        const response = await fetch('/api/ai/scan-menu', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageBase64 }),
        });
        const result = await response.json();
        if (!result.success) {
          throw new Error(result.error || 'Error desconocido');
        }
        setExtractedData(result.data);
      } catch (error) {
        setScanError(error.message || 'No se pudo procesar la imagen.');
      } finally {
        setIsScanning(false);
      }
    };
    reader.readAsDataURL(imageFile);
  };

  const handleImport = async () => {
    if (!extractedData || !supabase) return;
    setIsImporting(true);
    setImportError(null);
    setImportSuccess(false);
    let importedProducts = 0;
    let createdCategories = 0;
    const totalProducts = extractedData.categories.reduce((total, category) => total + (category.products?.length || 0), 0);
    try {
      const hasInvalidData = extractedData.categories.some((category) =>
        !category.name?.trim() || !Array.isArray(category.products) || category.products.some((product) =>
          !product.name?.trim() || !Number.isFinite(Number(product.price)) || Number(product.price) < 0
        )
      );
      if (hasInvalidData) throw new Error('Revisa los nombres de categorías, productos y precios antes de importar.');

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Debes iniciar sesión para importar datos');
      for (const category of extractedData.categories) {
        const { data: catData, error: catError } = await supabase
          .from('categories')
          .insert({
            store_id: user.id,
            name: category.name,
            slug: category.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
            sort_order: 0,
            is_active: true
          })
          .select('id')
          .single();
        if (catError) throw new Error(`No se pudo crear la categoría ${category.name}: ${catError.message}`);
        createdCategories += 1;
        for (const product of category.products) {
          const response = await fetch('/api/admin/products', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              category_id: catData.id,
              name: product.name,
              description: product.description || '',
              price: Number(product.price) || 0,
              image_url: '',
              is_available: true,
              is_featured: false,
              badge: '',
            }),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.ok) {
            throw new Error(result.error || `No se pudo importar "${product.name}".`);
          }
          importedProducts += 1;
        }
      }
      setImportSuccess(true);
      setTimeout(() => router.push('/admin/products'), 2000);
    } catch (error) {
      const message = error.message || 'Error al importar los datos';
      const isPartial = importedProducts > 0 || createdCategories > 0;
      setHasPartialImport(isPartial);
      setImportError(isPartial
        ? `Importación parcial: se crearon ${createdCategories} categorías y ${importedProducts} de ${totalProducts} productos. Descarta este análisis y revisa el inventario antes de volver a importar. ${message}`
        : message);
    } finally {
      setIsImporting(false);
    }
  };

  const updateCategoryName = (index, newName) => {
    setExtractedData((current) => ({
      ...current,
      categories: current.categories.map((category, categoryIndex) => categoryIndex === index ? { ...category, name: newName } : category),
    }));
  };

  const updateProductName = (catIndex, prodIndex, newName) => {
    setExtractedData((current) => ({
      ...current,
      categories: current.categories.map((category, categoryIndex) => categoryIndex === catIndex ? { ...category, products: category.products.map((product, productIndex) => productIndex === prodIndex ? { ...product, name: newName } : product) } : category),
    }));
  };

  const updateProductPrice = (catIndex, prodIndex, newPrice) => {
    setExtractedData((current) => ({
      ...current,
      categories: current.categories.map((category, categoryIndex) => categoryIndex === catIndex ? { ...category, products: category.products.map((product, productIndex) => productIndex === prodIndex ? { ...product, price: Number(newPrice) || 0 } : product) } : category),
    }));
  };

  const removeCategory = (index) => {
    if (!extractedData) return;
    setExtractedData((current) => ({ ...current, categories: current.categories.filter((_, categoryIndex) => categoryIndex !== index) }));
  };

  const removeProduct = (catIndex, prodIndex) => {
    if (!extractedData) return;
    setExtractedData((current) => ({
      ...current,
      categories: current.categories.map((category, categoryIndex) => categoryIndex === catIndex ? { ...category, products: category.products.filter((_, productIndex) => productIndex !== prodIndex) } : category),
    }));
  };

  const addCategory = () => {
    if (!extractedData) return;
    setExtractedData((current) => ({ ...current, categories: [...current.categories, { name: 'Nueva Categoría', products: [] }] }));
  };

  const addProductToCategory = (catIndex) => {
    if (!extractedData) return;
    setExtractedData((current) => ({
      ...current,
      categories: current.categories.map((category, categoryIndex) => categoryIndex === catIndex ? { ...category, products: [...category.products, { name: 'Nuevo Producto', price: 0, description: '' }] } : category),
    }));
  };

  const resetAll = () => {
    setImagePreview(null);
    setImageFile(null);
    setScanError(null);
    setExtractedData(null);
    setImportError(null);
    setImportSuccess(false);
    setHasPartialImport(false);
  };

  const categoryCount = extractedData?.categories?.length || 0;
  const productCount = extractedData?.categories?.reduce((total, category) => total + (category.products?.length || 0), 0) || 0;

  return (
    <div className="min-h-screen bg-background text-text">
      <div className="mx-auto max-w-6xl px-4 py-7 sm:px-6 lg:px-8">
        <header className="mb-8 flex flex-col gap-4 border-b border-secondary/10 pb-6 sm:flex-row sm:items-end sm:justify-between"><div><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-primary/15 bg-primary/5 px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-primary"><Sparkles className="h-3.5 w-3.5" /> Herramienta con IA</div><h1 className="text-3xl font-semibold tracking-tight">Importador de menús</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-text/55">Convierte una foto de tu menú en categorías, productos y precios editables antes de importarlos.</p></div><div className="rounded-xl border border-secondary/10 bg-card px-4 py-3 text-xs text-text/55"><span className="block font-semibold text-text">PNG · JPG · WEBP</span><span className="mt-1 block">Hasta 5 MB por imagen</span></div></header>

        <div className="mb-6 grid gap-3 sm:grid-cols-3"><div className={`rounded-xl border p-4 ${imagePreview ? 'border-primary/20 bg-primary/[0.035]' : 'border-secondary/10 bg-card'}`}><p className="text-[11px] font-semibold uppercase tracking-wider text-text/45">Paso 01</p><p className="mt-2 text-sm font-semibold">Sube tu menú</p><p className="mt-1 text-xs text-text/50">Selecciona una imagen clara.</p></div><div className={`rounded-xl border p-4 ${extractedData ? 'border-primary/20 bg-primary/[0.035]' : 'border-secondary/10 bg-card'}`}><p className="text-[11px] font-semibold uppercase tracking-wider text-text/45">Paso 02</p><p className="mt-2 text-sm font-semibold">Revisa los datos</p><p className="mt-1 text-xs text-text/50">Corrige nombres y precios.</p></div><div className={`rounded-xl border p-4 ${importSuccess ? 'border-primary/20 bg-primary/[0.035]' : 'border-secondary/10 bg-card'}`}><p className="text-[11px] font-semibold uppercase tracking-wider text-text/45">Paso 03</p><p className="mt-2 text-sm font-semibold">Importa a tu tienda</p><p className="mt-1 text-xs text-text/50">Confirma cuando esté listo.</p></div></div>

        <section className="rounded-2xl border border-secondary/10 bg-card p-5 shadow-sm sm:p-6">
          {!imagePreview ? <div onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop} onClick={() => document.getElementById('ai-image-input')?.click()} className={`flex min-h-[280px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-5 py-10 text-center transition ${isDragging ? 'border-primary bg-primary/10' : 'border-secondary/20 bg-secondary/[0.025] hover:border-primary/45 hover:bg-primary/[0.025]'}`}><div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><ImageIcon className="h-7 w-7" /></div><h2 className="text-lg font-semibold">Arrastra la foto de tu menú aquí</h2><p className="mt-2 text-sm text-text/50">o haz clic para seleccionar un archivo desde tu dispositivo.</p><span className="mt-5 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white">Seleccionar imagen</span><input id="ai-image-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImageUpload} className="hidden" /></div> : <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-center"><div className="flex min-w-0 items-center gap-4"><Image src={imagePreview} alt="Vista previa del menú cargado" width={128} height={128} unoptimized className="h-24 w-24 shrink-0 rounded-xl border border-secondary/10 object-cover sm:h-28 sm:w-28" /><div className="min-w-0"><p className="text-sm font-semibold">Imagen lista para analizar</p><p className="mt-1 truncate text-sm text-text/55">{imageFile?.name}</p><p className="mt-1 text-xs text-text/40">{imageFile ? `${(imageFile.size / (1024 * 1024)).toFixed(2)} MB` : ''}</p><button type="button" onClick={resetAll} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-text/55 hover:text-red-600"><X className="h-3.5 w-3.5" /> Quitar imagen</button></div></div><button type="button" onClick={handleScanMenu} disabled={isScanning || !!extractedData} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-white transition hover:brightness-95 disabled:opacity-50">{isScanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scan className="h-4 w-4" />}{isScanning ? 'Analizando menú...' : extractedData ? 'Análisis completado' : 'Analizar con IA'}</button></div>}
        </section>

        {isScanning && <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-5 rounded-2xl border border-primary/15 bg-card p-6"><div className="flex items-center gap-4"><div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Loader2 className="h-6 w-6 animate-spin" /></div><div><h3 className="font-semibold">Analizando la imagen</h3><p className="mt-1 text-sm text-text/50">Extrayendo categorías, nombres, descripciones y precios. Puede tardar un momento.</p></div></div><div className="mt-5 h-1.5 overflow-hidden rounded-full bg-secondary/10"><motion.div className="h-full rounded-full bg-primary" initial={{ width: '8%' }} animate={{ width: '88%' }} transition={{ duration: 12, repeat: Infinity, repeatType: 'reverse' }} /></div></motion.section>}

        {scanError && <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} role="alert" className="mt-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{scanError}</motion.div>}

        {extractedData && <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mt-7"><div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Revisión manual</p><h2 className="mt-1 text-2xl font-semibold">Contenido detectado</h2><p className="mt-1 text-sm text-text/50">La extracción puede contener errores. Revisa los datos antes de importar.</p></div><button type="button" onClick={addCategory} className="inline-flex items-center justify-center gap-2 rounded-xl border border-secondary/15 bg-card px-4 py-2.5 text-sm font-semibold hover:bg-secondary/5"><Plus className="h-4 w-4" /> Añadir categoría</button></div>
          <div className="mb-4 grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-secondary/10 bg-card p-4"><p className="text-xs text-text/45">Categorías detectadas</p><p className="mt-1 text-2xl font-semibold tabular-nums">{categoryCount}</p></div><div className="rounded-xl border border-secondary/10 bg-card p-4"><p className="text-xs text-text/45">Productos para importar</p><p className="mt-1 text-2xl font-semibold tabular-nums">{productCount}</p></div></div>
          <div className="space-y-4">{extractedData.categories.map((category, catIndex) => <motion.article key={catIndex} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="overflow-hidden rounded-2xl border border-secondary/10 bg-card"><div className="flex flex-wrap items-center gap-3 border-b border-secondary/10 bg-secondary/[0.025] px-4 py-3 sm:px-5"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-xs font-bold text-primary">{String(catIndex + 1).padStart(2, '0')}</span><input aria-label={`Nombre de categoría ${catIndex + 1}`} type="text" value={category.name} onChange={(e) => updateCategoryName(catIndex, e.target.value)} className="min-w-0 flex-1 border-b border-transparent bg-transparent py-1 text-base font-semibold outline-none focus:border-primary" /><span className="text-xs text-text/45">{category.products.length} productos</span><button type="button" onClick={() => addProductToCategory(catIndex)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-semibold text-primary hover:bg-primary/5"><Plus className="h-3.5 w-3.5" /> Producto</button><button type="button" onClick={() => removeCategory(catIndex)} aria-label="Eliminar categoría" className="rounded-lg p-2 text-text/40 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button></div>
            <div className="divide-y divide-secondary/10">{category.products.map((product, prodIndex) => <div key={prodIndex} className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1.2fr)_130px_minmax(0,1.5fr)_36px] sm:items-center sm:px-5"><input aria-label="Nombre del producto" type="text" value={product.name} onChange={(e) => updateProductName(catIndex, prodIndex, e.target.value)} placeholder="Nombre del producto" className="min-w-0 rounded-lg border border-secondary/10 bg-background px-3 py-2.5 text-sm outline-none focus:border-primary" /><div className="relative"><input aria-label="Precio del producto" type="number" value={product.price} onChange={(e) => updateProductPrice(catIndex, prodIndex, e.target.value)} placeholder="0.00" min="0" step="0.01" className="w-full rounded-lg border border-secondary/10 bg-background px-3 py-2.5 pr-12 text-sm tabular-nums outline-none focus:border-primary" /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-text/40">DOP</span></div><input aria-label="Descripción del producto" type="text" value={product.description || ''} onChange={(e) => setExtractedData((current) => ({ ...current, categories: current.categories.map((item, categoryIndex) => categoryIndex === catIndex ? { ...item, products: item.products.map((entry, productIndex) => productIndex === prodIndex ? { ...entry, description: e.target.value } : entry) } : item) }))} placeholder="Descripción opcional" className="min-w-0 rounded-lg border border-secondary/10 bg-background px-3 py-2.5 text-sm outline-none focus:border-primary" /><button type="button" onClick={() => removeProduct(catIndex, prodIndex)} aria-label="Eliminar producto" className="justify-self-end rounded-lg p-2 text-text/40 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button></div>)}</div>
          </motion.article>)}</div>

          {importError && <div role="alert" className="mt-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{importError}</div>}
          {importSuccess && <div role="status" className="mt-5 flex items-center gap-3 rounded-xl border border-primary/15 bg-primary/5 px-4 py-3 text-sm text-primary"><Check className="h-5 w-5 shrink-0" />Importación completada. Abriendo el inventario...</div>}
          <div className="mt-6 flex flex-col-reverse gap-3 border-t border-secondary/10 pt-5 sm:flex-row sm:items-center sm:justify-between"><button type="button" onClick={resetAll} disabled={isImporting} className="rounded-xl border border-secondary/15 px-4 py-3 text-sm font-semibold text-text/60 hover:bg-secondary/5 disabled:opacity-50">Descartar análisis</button><button type="button" onClick={handleImport} disabled={isImporting || importSuccess || hasPartialImport || productCount === 0 || !supabase} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50">{isImporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{isImporting ? 'Importando productos...' : hasPartialImport ? 'Revisa el inventario antes de continuar' : !supabase ? 'Conectando...' : `Importar ${productCount} productos`}</button></div>
        </motion.section>}
      </div>
    </div>
  );
}