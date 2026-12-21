'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Plus, Edit2, Trash2, Search, FolderOpen, ArrowLeft, Layers, CheckCircle2, CircleDashed } from 'lucide-react';
import { useRouter } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function CategoriesPage() {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const router = useRouter();

  // Lazy load Supabase client (para evitar errores en build) y garantizar que
  // la carga de datos NO corra antes de que el cliente exista (evita null.auth).
  const [supabase, setSupabase] = useState(null);

  const [formData, setFormData] = useState({
    name: '',
    slug: '',
    icon: '',
    image_url: '',
    is_active: true,
    sort_order: 0,
  });

  const loadCategories = useCallback(async (sb) => {
    const client = sb || supabase;
    if (!client) return;
    try {
      const { data: { user } } = await client.auth.getUser();
      if (!user) return;

      // Vía /api/store-data (service_role server-side): evita políticas RLS rotas
      const r = await fetch('/api/store-data?type=categories')
        .then((x) => x.json())
        .catch(() => ({}));

      setCategories(r.data || []);
    } catch (error) {
      console.warn('[Categories] No se pudieron cargar categorías:', error?.message);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    let cancelled = false;
    import('@/lib/supabase/client').then(({ createClient }) => {
      const sb = createClient();
      if (cancelled) return;
      setSupabase(sb);
      loadCategories(sb);
    }).catch((err) => {
      console.warn('[Categories] No se pudo inicializar Supabase:', err?.message);
    });
    return () => { cancelled = true; };
  }, [loadCategories]);

  const generateSlug = (name) => {
    return name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!supabase) return;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        alert('Debes iniciar sesión para guardar categorías');
        return;
      }

      const categoryData = {
        ...formData,
        slug: formData.slug || generateSlug(formData.name),
        store_id: user.id,
      };

      let error;
      if (editingCategory) {
        const result = await supabase.from('categories').update(categoryData).eq('id', editingCategory.id);
        error = result.error;
      } else {
        const result = await supabase.from('categories').insert(categoryData);
        error = result.error;
      }

      if (error) {
        console.error('Error saving category:', error);
        // PROMPT 13: mensaje seguro (el detalle técnico queda en el log).
        alert('No se pudo guardar la categoría. Verifica los datos e intenta de nuevo.');
        return;
      }

      setShowModal(false);
      setEditingCategory(null);
      resetForm();
      loadCategories();
      alert('Categoría guardada exitosamente');
    } catch (error) {
      console.error('Error saving category:', error);
      alert('Ocurrió un error inesperado al guardar la categoría. Intenta de nuevo.');
    }
  };

  const handleDelete = async (id) => {
    if (!confirm('¿Estás seguro de eliminar esta categoría? Los productos asociados quedarán sin categoría.')) return;
    await supabase.from('categories').delete().eq('id', id);
    loadCategories();
  };

  const resetForm = () => {
    setFormData({
      name: '',
      slug: '',
      icon: '',
      image_url: '',
      is_active: true,
      sort_order: 0,
    });
  };

  const openEditModal = (category) => {
    setEditingCategory(category);
    setFormData({
      name: category.name,
      slug: category.slug || '',
      icon: category.icon || '',
      image_url: category.image_url || '',
      is_active: category.is_active,
      sort_order: category.sort_order || 0,
    });
    setShowModal(true);
  };

  const filteredCategories = categories.filter(c =>
    c.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="min-h-screen bg-[#f4f6f3] text-[#18231e] dark:bg-[#0c1310] dark:text-[#edf4ef]">
      <header className="border-b border-[#e2e9e2] bg-white/90 backdrop-blur-xl dark:border-zinc-800 dark:bg-[#101914]/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-5 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <button onClick={() => router.back()} aria-label="Volver" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#e2e9e2] bg-white text-[#64736a] transition hover:bg-[#f3f6f2] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800">
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-400">Organización del catálogo</p>
              <h1 className="text-2xl font-semibold tracking-tight text-[#17231d] dark:text-white sm:text-3xl">Categorías</h1>
              <p className="mt-0.5 hidden text-sm text-[#7a887e] sm:block">Agrupa tus productos y mantén tu catálogo fácil de recorrer.</p>
            </div>
          </div>
          <button onClick={() => { resetForm(); setEditingCategory(null); setShowModal(true); }} className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#1e3b29] px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#2a5038] dark:bg-emerald-300 dark:text-[#102016] dark:hover:bg-emerald-200 sm:px-4">
            <Plus className="h-4 w-4" /><span className="hidden sm:inline">Nueva categoría</span><span className="sm:hidden">Nueva</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
        <section className="mb-7 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <article className="flex items-center gap-4 rounded-2xl border border-[#e2e9e2] bg-white p-4 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19]">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#edf4ee] text-[#315c3e] dark:bg-emerald-950/50 dark:text-emerald-300"><Layers className="h-5 w-5" /></div>
            <div><p className="text-xs font-medium text-[#7a887e] dark:text-zinc-400">Total de categorías</p><p className="mt-0.5 text-2xl font-semibold tabular-nums">{categories.length}</p></div>
          </article>
          <article className="flex items-center gap-4 rounded-2xl border border-[#e2e9e2] bg-white p-4 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19]">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"><CheckCircle2 className="h-5 w-5" /></div>
            <div><p className="text-xs font-medium text-[#7a887e] dark:text-zinc-400">Activas</p><p className="mt-0.5 text-2xl font-semibold tabular-nums">{categories.filter((category) => category.is_active).length}</p></div>
          </article>
          <article className="flex items-center gap-4 rounded-2xl border border-[#e2e9e2] bg-white p-4 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] dark:border-zinc-800 dark:bg-[#141e19]">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#f1f2ef] text-[#758078] dark:bg-zinc-800 dark:text-zinc-300"><CircleDashed className="h-5 w-5" /></div>
            <div><p className="text-xs font-medium text-[#7a887e] dark:text-zinc-400">Inactivas</p><p className="mt-0.5 text-2xl font-semibold tabular-nums">{categories.filter((category) => !category.is_active).length}</p></div>
          </article>
        </section>

        <section className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div><h2 className="text-lg font-semibold tracking-tight">Tu estructura</h2><p className="mt-0.5 text-sm text-[#7a887e] dark:text-zinc-400">{filteredCategories.length} {filteredCategories.length === 1 ? 'categoría encontrada' : 'categorías encontradas'}</p></div>
          <div className="relative w-full sm:max-w-sm">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8a968d]" />
            <input type="text" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Buscar categoría..." className="w-full rounded-xl border border-[#dfe7df] bg-white py-3 pl-10 pr-4 text-sm text-[#18231e] shadow-sm outline-none transition placeholder:text-[#9aa59d] focus:border-emerald-600 focus:ring-4 focus:ring-emerald-700/10 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white" />
          </div>
        </section>

        {/* Categories Grid */}
        {loading ? (
          <div className="rounded-2xl border border-[#e2e9e2] bg-white px-6 py-16 text-center dark:border-zinc-800 dark:bg-[#141e19]">
            <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-2 border-emerald-700 border-t-transparent dark:border-emerald-300" />
            <p className="text-sm text-[#7a887e] dark:text-zinc-400">Cargando categorías...</p>
          </div>
        ) : filteredCategories.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#cbd8cc] bg-white px-6 py-16 text-center dark:border-zinc-700 dark:bg-[#141e19]">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#edf4ee] text-[#53745a] dark:bg-zinc-800 dark:text-emerald-300"><FolderOpen className="h-7 w-7" /></div>
            <h3 className="text-base font-semibold">{searchTerm ? 'No encontramos coincidencias' : 'Tu catálogo todavía no tiene categorías'}</h3>
            <p className="mx-auto mt-1 max-w-sm text-sm text-[#7a887e] dark:text-zinc-400">{searchTerm ? 'Prueba con otro nombre o limpia la búsqueda.' : 'Crea una categoría para organizar tus productos y facilitar la navegación.'}</p>
            <button onClick={() => { resetForm(); setEditingCategory(null); setShowModal(true); }} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#1e3b29] px-4 py-2.5 text-sm font-semibold text-white dark:bg-emerald-300 dark:text-[#102016]"><Plus className="h-4 w-4" /> Crear categoría</button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filteredCategories.map((category) => (
              <motion.div
                key={category.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="group rounded-2xl border border-[#e2e9e2] bg-white p-5 shadow-[0_3px_14px_-10px_rgba(20,40,28,0.22)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#b8cdbb] hover:shadow-md dark:border-zinc-800 dark:bg-[#141e19] dark:hover:border-emerald-900"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-3 flex-1">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#e6eee6] bg-[#f2f6f1] text-2xl dark:border-zinc-700 dark:bg-zinc-800">
                      {category.icon || '📦'}
                    </div>
                    <div className="flex-1">
                      <h3 className="mb-1 truncate font-semibold text-[#1d2b22] dark:text-white">{category.name}</h3>
                      <p className="truncate text-xs text-[#89958b] dark:text-zinc-500">/{category.slug}</p>
                    </div>
                  </div>
                  <div className="flex gap-1 ml-2">
                    <button onClick={() => openEditModal(category)} aria-label={`Editar ${category.name}`} className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#e5ebe5] bg-white text-[#69776d] transition hover:border-[#c7d8c9] hover:bg-[#f3f7f2] hover:text-[#315c3e] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800">
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => handleDelete(category.id)} aria-label={`Eliminar ${category.name}`} className="flex h-9 w-9 items-center justify-center rounded-xl border border-red-100 bg-red-50 text-red-600 transition hover:bg-red-100 dark:border-red-950 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/60">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                    category.is_active
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900'
                      : 'bg-zinc-100 text-zinc-600 ring-1 ring-inset ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700'
                  }`}>
                    {category.is_active ? 'Activa' : 'Inactiva'}
                  </span>
                  <span className="text-xs font-medium text-[#89958b] dark:text-zinc-500">Posición {category.sort_order}</span>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </main>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101a13]/55 p-4 backdrop-blur-md">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            role="dialog"
            aria-modal="true"
            aria-label={editingCategory ? 'Editar categoría' : 'Crear categoría'}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[1.75rem] border border-black/5 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#141e19] sm:p-8"
          >
            <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-400">Configuración del catálogo</p>
            <h2 className="mb-6 text-2xl font-semibold tracking-tight text-[#17231d] dark:text-white">
              {editingCategory ? 'Editar Categoría' : 'Nueva Categoría'}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-text mb-1.5">Nombre</label>
                <input
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  onBlur={(e) => !editingCategory && setFormData({ ...formData, slug: generateSlug(e.target.value) })}
                  required
                  className="w-full rounded-xl border border-[#dfe7df] bg-[#f8faf7] px-4 py-3 text-sm text-[#18231e] outline-none transition focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-700/10 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-text mb-1.5">Slug (URL)</label>
                <input
                  type="text"
                  value={formData.slug}
                  onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                  placeholder="Se genera automáticamente"
                  className="w-full rounded-xl border border-[#dfe7df] bg-[#f8faf7] px-4 py-3 text-sm text-[#18231e] outline-none transition focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-700/10 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-text mb-1.5">Icono (emoji)</label>
                  <input
                    type="text"
                    value={formData.icon}
                    onChange={(e) => setFormData({ ...formData, icon: e.target.value })}
                    placeholder="🍕"
                    maxLength={2}
                    className="w-full rounded-xl border border-[#dfe7df] bg-[#f8faf7] px-4 py-3 text-sm text-[#18231e] outline-none transition focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-700/10 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-text mb-1.5">Orden</label>
                  <input
                    type="number"
                    value={formData.sort_order}
                    onChange={(e) => setFormData({ ...formData, sort_order: parseInt(e.target.value) || 0 })}
                    className="w-full rounded-xl border border-[#dfe7df] bg-[#f8faf7] px-4 py-3 text-sm text-[#18231e] outline-none transition focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-700/10 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-text mb-1.5">URL de Imagen (opcional)</label>
                <input
                  type="text"
                  value={formData.image_url}
                  onChange={(e) => setFormData({ ...formData, image_url: e.target.value })}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-[#dfe7df] bg-[#f8faf7] px-4 py-3 text-sm text-[#18231e] outline-none transition focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-700/10 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="is_active"
                  checked={formData.is_active}
                  onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                  className="w-4 h-4 rounded border-secondary/20 text-primary focus:ring-primary"
                />
                <label htmlFor="is_active" className="text-sm text-text cursor-pointer">
                  Categoría activa
                </label>
              </div>
              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => { setShowModal(false); setEditingCategory(null); resetForm(); }}
                  className="flex-1 rounded-xl border border-[#dfe7df] px-4 py-3 text-sm font-semibold text-[#536157] transition hover:bg-[#f4f7f3] dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-[#1e3b29] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#2a5038] dark:bg-emerald-300 dark:text-[#102016] dark:hover:bg-emerald-200"
                >
                  {editingCategory ? 'Guardar Cambios' : 'Crear Categoría'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}