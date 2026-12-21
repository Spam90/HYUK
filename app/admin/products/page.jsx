'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Plus, Edit2, Trash2, Search, Package, Image as ImageIcon, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import ProductModal from '@/components/admin/ProductModal';
import { getDbStatus } from '@/lib/db-status';
import { getProductLimit, getEffectivePlan } from '@/lib/config/plans';
import { STOCK_LOW_THRESHOLD } from '@/lib/inventory';

export const dynamic = 'force-dynamic';

export default function ProductsPage() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [showModal, setShowModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const router = useRouter();
  
    const [supabase, setSupabase] = useState(null);
  const [planProfile, setPlanProfile] = useState({ plan_type: 'free' });
  const plan = getEffectivePlan(planProfile);
  const trialActive = String(planProfile?.plan_type ?? planProfile?.plan ?? 'free').trim().toLowerCase() === 'free' && plan === 'pro';
  // Map product_id -> { total, low } (cargado de product_skus; null si tabla inexistente)
  const [stockLevels, setStockLevels] = useState(null);

  // Regla de negocio v2: el límite de productos SOLO aplica al CREAR, y solo para
  // cuentas Free con trial vencido. Durante el trial (28 días) hay acceso Pro.
  const limitedPlan = plan === 'free';
  const productLimit = limitedPlan ? getProductLimit('free') : Infinity;
  const planReached = limitedPlan && products.length >= productLimit;
  
  useEffect(() => {
    import('@/lib/supabase/client').then(({ createClient }) => {
      setSupabase(createClient());
    });
  }, []);

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    price: '',
    original_price: '',
    category_id: '',
    is_available: true,
    is_featured: false,
    badge: '',
    image_url: '',
    flash_sale_end: '',
    flash_sale_price: '',
  });

  const loadData = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.push('/login');
        return;
      }

      const db = await getDbStatus();
      const cols = [];
      if (db.planColumn) cols.push(db.planColumn);
      if (db.trialEnds) cols.push('trial_ends_at');
      cols.push('subscription_status', 'plan_expires_at');
      const profileQuery = cols.length
        ? supabase.from('profiles').select(cols.join(', ')).eq('id', user.id).maybeSingle()
        : Promise.resolve({ data: null });
      // Lecturas vía /api/store-data (service_role server-side) — evita
      // las políticas RLS rotas (request.store_slug) del rol autenticado.
      const [catResponse, prodResponse, skuResponse, profileRes] = await Promise.all([
        fetch('/api/store-data?type=categories', { cache: 'no-store' }),
        fetch('/api/store-data?type=products', { cache: 'no-store' }),
        fetch('/api/store-data?type=skus', { cache: 'no-store' }).catch(() => null),
        profileQuery,
      ]);
      const [catR, prodR, skuR] = await Promise.all([
        catResponse.json(),
        prodResponse.json(),
        skuResponse ? skuResponse.json().catch(() => null) : Promise.resolve(null),
      ]);
      if (!catResponse.ok || !catR?.ok || !prodResponse.ok || !prodR?.ok) {
        throw new Error('No se pudieron cargar los productos y categorías.');
      }

      const profile = profileRes.data;
      setCategories(Array.isArray(catR.data) ? catR.data : []);
      setProducts(Array.isArray(prodR.data) ? prodR.data.map((product) => ({ ...product, original_price: product.original_price ?? product.compare_at_price ?? null })) : []);
      setLoadError('');
      setPlanProfile(profile || { plan_type: 'free' });

      // Inventario (SKUs): objeto plano -> Map para la UI
      setStockLevels(skuR?.ok && skuR.data ? new Map(Object.entries(skuR.data)) : null);
      // Normalizar a minúscula: la BD pudo tener valores legacy "Pro" (capitalizado)

    } catch (error) {
      console.error('Error loading data:', error);
      setLoadError(error.message || 'No se pudieron cargar los productos.');
    } finally {
      setLoading(false);
    }
  }, [supabase, router]);

  useEffect(() => {
    if (supabase) {
      loadData();
    }
  }, [supabase, loadData]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const productData = {
        ...formData,
        price: parseFloat(formData.price) || 0,
        original_price: formData.original_price ? parseFloat(formData.original_price) : null,
        flash_sale_price: formData.flash_sale_price ? parseFloat(formData.flash_sale_price) : null,
        flash_sale_end: formData.flash_sale_end || null,
        image_url: formData.image_url || null,
        badge: formData.badge || null,
        is_featured: Boolean(formData.is_featured),
        category_id: formData.category_id || null,
      };
      const response = await fetch('/api/admin/products', {
        method: editingProduct ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingProduct ? { ...productData, id: editingProduct.id } : productData),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) {
        alert(result.error || 'No se pudo guardar el producto. Verifica los datos e intenta de nuevo.');
        return;
      }

      setShowModal(false);
      setEditingProduct(null);
      resetForm();
      await loadData();
      alert('Producto guardado exitosamente');
    } catch (error) {
      console.error('Error saving product:', error);
      alert('Ocurrió un error inesperado al guardar el producto. Intenta de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!confirm('¿Estás seguro de eliminar este producto?')) return;
    try {
      const response = await fetch(`/api/admin/products?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) {
        alert(result.error || 'No se pudo eliminar el producto. Intenta de nuevo.');
        return;
      }
      await loadData();
    } catch (error) {
      console.error('Error deleting product:', error);
      alert('Ocurrió un error al eliminar el producto.');
    }
  };

  const toggleAvailability = async (product) => {
    try {
      const response = await fetch('/api/admin/products', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: product.id, is_available: !product.is_available }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) {
        alert(result.error || 'No se pudo cambiar la disponibilidad del producto.');
        return;
      }
      await loadData();
    } catch (error) {
      console.error('Error updating product availability:', error);
      alert('Ocurrió un error al cambiar la disponibilidad.');
    }
  };

  const resetForm = () => {
    setFormData({
      name: '',
      description: '',
      price: '',
      original_price: '',
      category_id: '',
      is_available: true,
      is_featured: false,
      badge: '',
      image_url: '',
      flash_sale_end: '',
      flash_sale_price: '',
    });
  };

  const openEditModal = (product) => {
    setEditingProduct(product);
    setFormData({
      name: product.name,
      description: product.description || '',
      price: product.price.toString(),
      original_price: product.original_price?.toString() || '',
      category_id: product.category_id || '',
      is_available: product.is_available,
      is_featured: product.is_featured,
      badge: product.badge || '',
      image_url: product.image_url || '',
      flash_sale_end: product.flash_sale_end || '',
      flash_sale_price: product.flash_sale_price || '',
    });
    setShowModal(true);
  };

  const filteredProducts = products.filter(p => {
    const matchesSearch = p.name.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = filterCategory === 'all' || p.category_id === filterCategory;
    return matchesSearch && matchesCategory;
  });

  if (loading) {
    return (
      <main className="min-h-screen bg-[#f4f6f3] px-4 py-10 dark:bg-[#0c1310]">
        <div className="mx-auto max-w-7xl animate-pulse space-y-6">
          <div className="h-9 w-64 rounded-lg bg-zinc-200 dark:bg-zinc-800" />
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[1, 2, 3, 4].map((item) => <div key={item} className="h-28 rounded-2xl bg-zinc-200 dark:bg-zinc-800" />)}
          </div>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3].map((item) => <div key={item} className="h-80 rounded-2xl bg-zinc-200 dark:bg-zinc-800" />)}
          </div>
        </div>
      </main>
    );
  }

  const availableCount = products.filter((product) => product.is_available).length;
  const unavailableCount = products.length - availableCount;
  const lowStockCount = stockLevels ? Array.from(stockLevels.values()).filter((value) => value.low).length : 0;
  const getCategoryName = (categoryId) => categories.find((category) => category.id === categoryId)?.name || 'Sin categoría';

  return (
    <main className="min-h-screen bg-[#f4f6f3] text-[#18231e] dark:bg-[#0c1310] dark:text-[#edf4ef]">
      <div className="mx-auto max-w-[1440px] px-4 pb-12 pt-7 sm:px-6 lg:px-10 lg:pt-10">
        <section className="mb-7 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Catálogo e inventario
            </div>
            <h1 className="text-3xl font-semibold tracking-[-0.04em] text-[#17231d] dark:text-white sm:text-[2.5rem]">Tus productos</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-[#68766e] dark:text-zinc-400">Organiza tu oferta, cuida la disponibilidad y mantén tu catálogo actualizado.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-xl border border-[#e2e8e2] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#68766e] shadow-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              {trialActive ? 'Prueba Pro activa' : plan === 'free' ? 'Plan gratuito' : 'Plan ' + plan}
            </span>
            <button onClick={() => { if (planReached) return; resetForm(); setEditingProduct(null); setShowModal(true); }} disabled={planReached} className="inline-flex items-center gap-2 rounded-xl bg-[#1e3b29] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#2a5038] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-300 dark:text-[#102016] dark:hover:bg-emerald-200">
              <Plus className="h-4 w-4" /> Añadir producto
            </button>
          </div>
        </section>

        <section aria-label="Resumen del catálogo" className="mb-7 grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[
            { label: 'Productos en catálogo', value: products.length, detail: 'Artículos registrados', icon: Package, color: 'text-slate-700 bg-slate-100 dark:text-slate-300 dark:bg-slate-400/10' },
            { label: 'Disponibles', value: availableCount, detail: 'Visibles para tus clientes', icon: ImageIcon, color: 'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-400/10' },
            { label: 'No disponibles', value: unavailableCount, detail: 'Ocultos temporalmente', icon: X, color: 'text-amber-700 bg-amber-50 dark:text-amber-300 dark:bg-amber-400/10' },
            { label: 'Stock bajo', value: lowStockCount, detail: 'Requieren atención', icon: Package, color: 'text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-400/10' },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <article key={stat.label} className="rounded-2xl border border-[#e4e9e3] bg-white p-4 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19] sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#758178] dark:text-zinc-400 sm:text-[11px]">{stat.label}</span>
                  <span className={'flex h-9 w-9 items-center justify-center rounded-xl ' + stat.color}><Icon className="h-4 w-4" /></span>
                </div>
                <p className="mt-4 text-2xl font-semibold leading-none tracking-tight text-[#17231d] dark:text-white">{stat.value.toLocaleString('es-DO')}</p>
                <p className="mt-2 text-[11px] text-[#849087] dark:text-zinc-500">{stat.detail}</p>
              </article>
            );
          })}
        </section>

        {planReached && (
          <section className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-amber-200 bg-[#fff8e9] p-5 dark:border-amber-900/50 dark:bg-amber-950/20 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-300">Has alcanzado el límite del Plan Gratuito ({products.length}/{productLimit})</p>
              <p className="mt-1 text-xs leading-5 text-amber-800/80 dark:text-amber-400">Tus productos siguen visibles. Actualiza tu plan para seguir ampliando el catálogo.</p>
            </div>
            <a href="/admin/settings" className="inline-flex shrink-0 items-center justify-center rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-amber-700">Ver planes</a>
          </section>
        )}

        {loadError && (
          <div role="alert" className="mb-5 flex flex-col justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-900/50 dark:bg-red-950/20 sm:flex-row sm:items-center">
            <p className="text-sm text-red-700 dark:text-red-300">{loadError}</p>
            <button type="button" onClick={() => { setLoading(true); loadData(); }} className="shrink-0 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">Reintentar</button>
          </div>
        )}

        {lowStockCount > 0 && (
          <div className="mb-5 flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/40 dark:bg-rose-950/20 dark:text-rose-300">
            <Package className="h-4 w-4 shrink-0" />
            <span><strong>{lowStockCount} producto(s)</strong> con stock bajo (≤ {STOCK_LOW_THRESHOLD}). Revisa sus variantes antes de recibir nuevos pedidos.</span>
          </div>
        )}

        <section className="mb-6 rounded-2xl border border-[#e3e9e2] bg-white p-4 shadow-[0_4px_20px_-16px_rgba(20,40,28,0.25)] dark:border-zinc-800 dark:bg-[#141e19] sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full lg:max-w-md">
              <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a968d]" />
              <input type="search" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Buscar por nombre de producto…" aria-label="Buscar productos" className="w-full rounded-xl border border-[#e3e9e2] bg-[#f8faf7] py-3 pl-11 pr-4 text-sm text-[#26352b] outline-none transition placeholder:text-[#a1aca4] focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 dark:border-zinc-700 dark:bg-[#101813] dark:text-white dark:placeholder:text-zinc-600" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => setFilterCategory('all')} aria-pressed={filterCategory === 'all'} className={'rounded-lg px-3.5 py-2 text-xs font-semibold transition ' + (filterCategory === 'all' ? 'bg-[#1e3b29] text-white dark:bg-emerald-300 dark:text-[#102016]' : 'border border-[#e3e9e2] bg-white text-[#718076] hover:bg-[#f5f8f4] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400')}>
                Todas <span className="ml-1 opacity-70">{products.length}</span>
              </button>
              {categories.map((category) => (
                <button key={category.id} onClick={() => setFilterCategory(category.id)} aria-pressed={filterCategory === category.id} className={'rounded-lg px-3.5 py-2 text-xs font-semibold transition ' + (filterCategory === category.id ? 'bg-[#1e3b29] text-white dark:bg-emerald-300 dark:text-[#102016]' : 'border border-[#e3e9e2] bg-white text-[#718076] hover:bg-[#f5f8f4] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400')}>
                  {category.icon} {category.name}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-[#edf0ec] pt-3 text-[11px] text-[#8a968d] dark:border-zinc-800 dark:text-zinc-500">
            <span>Mostrando <strong className="text-[#4f5f54] dark:text-zinc-300">{filteredProducts.length}</strong> de {products.length} productos</span>
            {searchTerm && <button onClick={() => setSearchTerm('')} className="font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400">Limpiar búsqueda</button>}
          </div>
        </section>

        {filteredProducts.length === 0 ? (
          <section className="rounded-[24px] border border-dashed border-[#d6dfd6] bg-white px-6 py-16 text-center dark:border-zinc-700 dark:bg-[#141e19]">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#edf3ed] text-[#6b806f] dark:bg-zinc-800 dark:text-zinc-400"><Package className="h-7 w-7" /></div>
            <h2 className="mt-5 text-lg font-semibold text-[#243229] dark:text-white">{products.length === 0 ? 'Tu catálogo está esperando su primer producto' : 'No encontramos coincidencias'}</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#849087] dark:text-zinc-500">{products.length === 0 ? 'Añade artículos con sus fotografías, precios y detalles para empezar a construir tu escaparate.' : 'Prueba con otro nombre o selecciona una categoría diferente.'}</p>
            {products.length === 0 ? (
              <button onClick={() => { if (planReached) return; resetForm(); setEditingProduct(null); setShowModal(true); }} disabled={planReached} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#1e3b29] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#2a5038] disabled:opacity-50 dark:bg-emerald-300 dark:text-[#102016]"><Plus className="h-4 w-4" /> Crear primer producto</button>
            ) : (
              <button onClick={() => { setSearchTerm(''); setFilterCategory('all'); }} className="mt-6 text-sm font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400">Restablecer filtros</button>
            )}
          </section>
        ) : (
          <section aria-label="Lista de productos" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {filteredProducts.map((product, index) => {
              const stock = stockLevels?.get(product.id);
              const categoryName = getCategoryName(product.category_id);
              return (
                <motion.article key={product.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, delay: Math.min(index * 0.025, 0.2) }} className="group overflow-hidden rounded-[20px] border border-[#e3e9e2] bg-white shadow-[0_4px_18px_-15px_rgba(20,40,28,0.28)] transition duration-200 hover:-translate-y-1 hover:border-[#cbd8ce] hover:shadow-[0_16px_32px_-20px_rgba(20,40,28,0.3)] dark:border-zinc-800 dark:bg-[#141e19] dark:hover:border-zinc-700">
                  <div className="relative aspect-[1.55/1] overflow-hidden bg-[#edf1ec] dark:bg-zinc-800">
                    {product.image_url ? (
                      <img src={product.image_url} alt={product.name} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.035]" />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#9aa69c] dark:text-zinc-600">
                        <ImageIcon className="h-8 w-8" />
                        <span className="text-[10px] font-semibold uppercase tracking-[0.14em]">Sin fotografía</span>
                      </div>
                    )}
                    <div className="absolute left-3 top-3 flex flex-wrap gap-2">
                      <span className={'rounded-full px-2.5 py-1 text-[10px] font-bold shadow-sm ' + (product.is_available ? 'bg-white/95 text-emerald-800' : 'bg-[#282e2a]/90 text-white')}>{product.is_available ? 'Disponible' : 'Oculto'}</span>
                      {product.is_featured && <span className="rounded-full bg-[#f6e8c7]/95 px-2.5 py-1 text-[10px] font-bold text-[#75551d]">Destacado</span>}
                    </div>
                    <button onClick={() => openEditModal(product)} aria-label={'Editar ' + product.name} className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-[#34463a] opacity-0 shadow-sm transition hover:bg-white group-hover:opacity-100 focus:opacity-100">
                      <Edit2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="p-4 sm:p-5">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <span className="truncate text-[10px] font-bold uppercase tracking-[0.14em] text-[#87938a] dark:text-zinc-500">{categoryName}</span>
                      {stock ? (
                        <span className={'shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ' + (stock.low ? 'bg-rose-50 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300' : 'bg-[#edf5ef] text-[#52725a] dark:bg-emerald-400/10 dark:text-emerald-300')}>{stock.total} en stock</span>
                      ) : (
                        <span className="shrink-0 rounded-full bg-[#f2f4f1] px-2 py-1 text-[10px] font-medium text-[#89948c] dark:bg-zinc-800 dark:text-zinc-500">Sin SKU</span>
                      )}
                    </div>
                    <h3 className="line-clamp-1 text-base font-semibold tracking-tight text-[#223027] dark:text-white">{product.name}</h3>
                    <p className="mt-1.5 min-h-[36px] line-clamp-2 text-xs leading-[18px] text-[#829087] dark:text-zinc-500">{product.description || 'Sin descripción añadida.'}</p>
                    <div className="mt-4 flex items-end justify-between border-t border-[#edf0ec] pt-4 dark:border-zinc-800">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#98a39a] dark:text-zinc-600">Precio</p>
                        <div className="mt-1 flex items-baseline gap-2">
                          <span className="text-xl font-semibold tracking-tight text-[#1d3023] dark:text-white">{'$' + Number(product.price || 0).toFixed(2)}</span>
                          {product.original_price && <span className="text-xs text-[#9aa49d] line-through">{'$' + Number(product.original_price).toFixed(2)}</span>}
                        </div>
                      </div>
                      <button onClick={() => toggleAvailability(product)} aria-label={(product.is_available ? 'Ocultar ' : 'Mostrar ') + product.name} aria-pressed={product.is_available} className={'relative h-6 w-11 rounded-full transition-colors ' + (product.is_available ? 'bg-emerald-500' : 'bg-[#cbd3cc] dark:bg-zinc-700')}>
                        <span className={'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all ' + (product.is_available ? 'left-[22px]' : 'left-0.5')} />
                      </button>
                    </div>
                    <div className="mt-4 grid grid-cols-[1fr_auto] gap-2">
                      <button onClick={() => openEditModal(product)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#edf3ed] px-3 py-2.5 text-xs font-semibold text-[#31543a] transition hover:bg-[#e2eee3] dark:bg-emerald-400/10 dark:text-emerald-300 dark:hover:bg-emerald-400/15"><Edit2 className="h-3.5 w-3.5" /> Editar producto</button>
                      <button onClick={() => handleDelete(product.id)} aria-label={'Eliminar ' + product.name} className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#e8ede7] text-[#9a6a6a] transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-zinc-800 dark:text-zinc-500 dark:hover:border-rose-900/50 dark:hover:bg-rose-400/10 dark:hover:text-rose-300"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </section>
        )}
      </div>

      <ProductModal
        open={showModal}
        formData={formData}
        setFormData={setFormData}
        onSubmit={handleSubmit}
        isSubmitting={saving}
        onClose={() => { setShowModal(false); setEditingProduct(null); resetForm(); }}
        categories={categories}
        editingProduct={editingProduct}
      />
    </main>
  );
}
