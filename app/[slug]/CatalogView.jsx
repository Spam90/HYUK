'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, ShoppingBag, X, ChevronRight } from 'lucide-react';
import ThemeProvider from '@/components/theme/ThemeProvider';
import { CartProvider, useCart } from '@/context/CartContext';
import HeaderVariant from '@/components/catalog/HeaderVariant';
import CategoryNav from '@/components/catalog/CategoryNav';
import ProductGrid from '@/components/catalog/ProductGrid';
import CartDrawer from '@/components/catalog/CartDrawer';
import PromoBanner from '@/components/catalog/PromoBanner';
import ProductModal from '@/components/catalog/ProductModal';
import SocialFooter from '@/components/catalog/SocialFooter';
import { track } from '@/lib/analytics';

// Componente interno para acceder al carrito
function CatalogContent({ store, categories, products, settings }) {
  const [activeCategory, setActiveCategory] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const { cartItems, openCart, cartCount, addItem, addItemWithOptions } = useCart();

  // Registrar una visita al catálogo (analytics) al montar el componente.
  useEffect(() => {
    if (store?.id) track(store.id, 'pageView');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store?.id]);

  const handleAddItem = (product, quantity = 1, selectedOptions = [], notes = '') => {
    addItem(product, quantity, selectedOptions, notes);
    if (store?.id) track(store.id, 'addToCart', { productId: product.id, name: product.name, quantity });
  };

  // Demo data if no props provided
  const demoStore = store || {
    business_name: 'Mi Tienda Demo',
    store_name: 'Mi Tienda Demo',
    tagline: 'Los mejores productos',
    phone_whatsapp: '1234567890'
  };

  const demoCategories = categories || [
    { id: '1', name: 'Todos', icon: '📦', is_active: true },
    { id: '2', name: 'Comida', icon: '🍕', is_active: true },
    { id: '3', name: 'Bebidas', icon: '🥤', is_active: true },
  ];

  const demoProducts = useMemo(() => products || [
    {
      id: '1',
      name: 'Producto Demo 1',
      description: 'Descripción del producto demo',
      price: 99.00,
      original_price: 120.00,
      image_url: '',
      is_available: true,
      category_id: '2',
      badge: 'Popular',
      options: []
    },
    {
      id: '2',
      name: 'Producto Demo 2',
      description: 'Otro producto de ejemplo',
      price: 150.00,
      original_price: null,
      image_url: '',
      is_available: true,
      category_id: '3',
      badge: 'Nuevo',
      options: []
    },
    {
      id: '3',
      name: 'Producto Demo 3',
      description: 'Tercer producto demo',
      price: 75.50,
      original_price: 100.00,
      image_url: '',
      is_available: true,
      category_id: '2',
      badge: null,
      options: []
    },
  ], [products]);

  const demoSettings = settings || {
    theme: {
      primaryColor: '#10B981',
      secondaryColor: '#0F172A',
      backgroundColor: '#FAFAFA',
      cardBackgroundColor: '#FFFFFF',
      textColor: '#0F172A',
      accentColor: '#F59E0B',
      borderRadius: 'rounded-2xl',
      fontFamily: 'font-sans',
      mode: 'light'
    },
    layout: {
      productGrid: 'grid-2-col',
      headerStyle: 'banner-large',
      categoryStyle: 'pills-scroll',
      productCardStyle: 'modern-shadow',
      layoutType: 'grid_modern'
    },
    banner: {
      imageUrl: '',
      tagline: '¡Los mejores productos a un clic!',
      showAnnouncementBar: true,
      announcementText: '🚚 Envíos gratis en pedidos mayores a $1,000'
    },
    whatsapp_checkout: {
      customMessageHeader: '🛒 *¡NUEVO PEDIDO DE CLIENTE!*',
      askForAddress: true,
      askForPaymentMethod: true,
      paymentOptions: ['Efectivo', 'Transferencia / Zelle', 'Tarjeta al recibir'],
      requireClientName: true,
      deliveryMethods: ['A domicilio', 'Retiro en local']
    },
    marketing: {
      showAnnouncementBar: true,
      announcementText: '🎉 ¡Usa el cupón HYUK10 para obtener 10% de descuento en tu primer pedido!',
      showPopup: false,
      popupTitle: '🎁 ¡Bienvenido a nuestra tienda!',
      popupText: 'Obtén un 10% de descuento en tu primer pedido usando el cupón HYUK10.',
      popupButtonLabel: '¡Comenzar!',
    }
  };

  // Filtrar productos por categoría seleccionada
  const filteredProducts = activeCategory
    ? demoProducts.filter(p => p.category_id === activeCategory)
    : demoProducts;

  const isStoreOpen = demoStore.is_open !== false;
  const storeUrl = demoStore.slug ? `https://${demoStore.slug}.hyuk.app` : (typeof window !== 'undefined' ? window.location.href : '');
    const storeCurrency = demoStore.store_currency || 'USD';

  // --- Límite de productos por plan (Free = 6 visibles) ---
  // NOTA: el catálogo público SIEMPRE muestra todos los productos.
  // El plan (y el trial) nunca recorta ni oculta nada para el visitante (regla de negocio v2).

  // Agrupar productos por categoría para mostrar secciones
  const groupedByCategory = !activeCategory && demoCategories.length > 0
    ? demoCategories.map(cat => ({
        category: cat,
        products: demoProducts.filter(p => p.category_id === cat.id),
      })).filter(group => group.products.length > 0)
    : [];

  const showGroupedLayout = !activeCategory && groupedByCategory.length > 0;

  // Búsqueda en tiempo real (filtrado local)
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return null;
    
    const query = searchQuery.trim().toLowerCase();
    return demoProducts.filter(product => 
      product.name.toLowerCase().includes(query) ||
      product.description?.toLowerCase().includes(query)
    );
  }, [searchQuery, demoProducts]);

  const hasSearchQuery = searchQuery.trim().length > 0;

  return (
    <div className="min-h-screen bg-background text-text">
          {/* Announcement Bar + Popup Promocional */}
          <PromoBanner settings={demoSettings} storeId={demoStore.id} />

          {/* Header */}
                    <HeaderVariant
            store={demoStore}
            settings={demoSettings}
            style={demoSettings?.layout?.headerStyle}
            storeUrl={storeUrl}
            onCartClick={() => {}}
          />

          {/* Search Bar - Fixed */}
          <div className="sticky top-0 z-30 border-b border-secondary/10 bg-background/90 backdrop-blur-xl">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text/30" />
                <input
                  type="text"
                  aria-label="Buscar productos"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar productos..."
                  className="w-full pl-11 pr-11 py-3.5 rounded-2xl border border-secondary/15 bg-card text-sm text-text placeholder:text-text/40 shadow-sm focus:outline-none focus:border-primary/60 focus:ring-4 focus:ring-primary/10 transition-all"
                />
                {hasSearchQuery && (
                  <button
                    type="button"
                    aria-label="Limpiar búsqueda"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-secondary/10 flex items-center justify-center hover:bg-secondary/20 transition-colors"
                  >
                    <X className="w-3 h-3 text-text/60" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Navegación de categorías */}
          {demoCategories.length > 0 && !hasSearchQuery && (
            <CategoryNav
              categories={demoCategories}
              activeCategory={activeCategory}
              onSelectCategory={setActiveCategory}
              settings={demoSettings}
            />
          )}

                    {/* Contenido principal */}
          <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
            <div className="mb-8 flex flex-col gap-3 border-b border-secondary/10 pb-6 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-text/40">Nuestra selección</p>
                <h2 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">
                  {hasSearchQuery ? 'Resultados de búsqueda' : activeCategory ? (demoCategories.find((category) => category.id === activeCategory)?.name || 'Categoría') : 'Explora el catálogo'}
                </h2>
                <p className="mt-1.5 text-sm text-text/50">
                  {hasSearchQuery ? `Productos que coinciden con “${searchQuery}”.` : 'Encuentra algo que te guste y prepáralo para tu pedido.'}
                </p>
              </div>
              <span className="w-fit rounded-full border border-secondary/15 bg-card px-3.5 py-2 text-xs font-medium text-text/60">
                {searchResults?.length ?? filteredProducts.length} productos
              </span>
            </div>
            {/* Si estamos filtrando por categoría activa */}
            {activeCategory && !hasSearchQuery && (
              <motion.div
                key={activeCategory}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
              >
                {(() => {
                  const activeCat = demoCategories.find(c => c.id === activeCategory);
                  return (
                    <>
                      {activeCat?.image_url && (
                        <div className="relative h-36 rounded-theme-xl overflow-hidden mb-4">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={activeCat.image_url}
                            alt={activeCat.name}
                            className="object-cover w-full h-full"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent flex items-end p-4">
                            <h2 className="text-white font-bold text-xl">{activeCat.name}</h2>
                          </div>
                        </div>
                      )}
                      <ProductGrid
                        products={filteredProducts}
                        settings={demoSettings}
                        categories={demoCategories}
                        currency={storeCurrency}
                        onProductClick={setSelectedProduct}
                      />
                    </>
                  );
                })()}
              </motion.div>
            )}

            {/* Resultados de búsqueda */}
            {hasSearchQuery && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <div className="flex items-center gap-2 mb-4">
                  <Search className="w-5 h-5 text-text/40" />
                  <h2 className="text-lg font-bold text-text">
                    Resultados para &ldquo;{searchQuery}&rdquo;
                  </h2>
                  <span className="text-sm text-text/40">
                    ({searchResults?.length || 0} productos)
                  </span>
                </div>

                {searchResults && searchResults.length > 0 ? (
                  <ProductGrid
                    products={searchResults}
                    settings={demoSettings}
                    categories={demoCategories}
                    currency={storeCurrency}
                    onProductClick={setSelectedProduct}
                  />
                ) : (
                  <div className="text-center py-12">
                    <p className="text-text/40 text-lg">No se encontraron productos</p>
                    <p className="text-text/30 text-sm mt-2">Intenta con otra búsqueda</p>
                  </div>
                )}
              </motion.div>
            )}

            {/* Vista agrupada por categorías */}
            {showGroupedLayout && !hasSearchQuery && (
              <div className="space-y-14">
                {groupedByCategory.map((group, groupIndex) => (
                  <motion.section
                    key={group.category.id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, delay: groupIndex * 0.1 }}
                  >
                    {/* Título de categoría */}
                    <div className="flex items-center gap-3 mb-4">
                      <div
                        className="w-1 h-6 rounded-full"
                        style={{ backgroundColor: demoSettings.theme.primaryColor }}
                      />
                      <h2 className="text-xl font-bold text-text">
                        {group.category.name}
                      </h2>
                      <span className="text-sm text-text/40 font-medium">
                        {group.products.length} {group.products.length === 1 ? 'producto' : 'productos'}
                      </span>
                    </div>

                    {group.category.description && (
                      <p className="text-sm text-text/50 mb-4 -mt-2">
                        {group.category.description}
                      </p>
                    )}

                    <ProductGrid
                      products={group.products}
                      settings={demoSettings}
                      categories={demoCategories}
                      currency={storeCurrency}
                      onProductClick={setSelectedProduct}
                    />
                  </motion.section>
                ))}
              </div>
            )}

            {/* Vista simple (sin agrupar) */}
                        {!hasSearchQuery && !showGroupedLayout && !activeCategory && (
              <ProductGrid
                products={filteredProducts}
                settings={demoSettings}
                categories={demoCategories}
                currency={storeCurrency}
                onProductClick={setSelectedProduct}
              />
            )}

            {/* Footer de la tienda */}
            <footer className="mt-20 border-t border-secondary/10 pt-10 pb-8 text-center">
              <div
                className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg"
                style={{ backgroundColor: demoSettings.theme.primaryColor }}
              >
                <span className="text-xl font-bold">
                  {demoStore.store_name?.charAt(0) || demoStore.full_name?.charAt(0) || 'S'}
                </span>
              </div>
              <p className="mt-3 text-sm font-semibold text-text">
                {demoStore.store_name || demoStore.full_name || 'Mi Tienda'}
              </p>
              <SocialFooter store={demoStore} settings={demoSettings} />
              <p className="text-xs text-text/40 mt-1">
                Catálogo digital · {new Date().getFullYear()}
              </p>
            </footer>
          </main>

          {/* Banner de tienda cerrada */}
          {!isStoreOpen && (
            <div className="fixed bottom-24 inset-x-4 md:left-1/2 md:-translate-x-1/2 md:max-w-sm z-[60]">
              <div className="bg-zinc-900/95 dark:bg-black/85 backdrop-blur-md text-white text-sm font-semibold px-5 py-3.5 rounded-2xl shadow-2xl flex items-center justify-center gap-2 border border-white/10">
                🔒 Tienda cerrada en este momento
              </div>
            </div>
          )}

          {/* Floating Cart Bar */}
          <AnimatePresence>
            {cartCount > 0 && (
              <motion.div
                initial={{ y: 100, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 100, opacity: 0 }}
                transition={{ type: 'spring', damping: 30, stiffness: 300 }}
                className="fixed bottom-4 left-4 right-4 md:left-auto md:right-8 md:w-96 z-40"
              >
                <button
                  onClick={openCart}
                  className="w-full bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-zinc-800 p-4 flex items-center justify-between hover:shadow-3xl transition-shadow"
                  style={{ 
                    boxShadow: `0 8px 32px ${demoSettings.theme.primaryColor}30`
                  }}
                >
                  <div className="flex items-center gap-3">
                    <div 
                      className="w-12 h-12 rounded-xl flex items-center justify-center text-white relative"
                      style={{ backgroundColor: demoSettings.theme.primaryColor }}
                    >
                      <ShoppingBag className="w-6 h-6" />
                      <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 rounded-full text-white text-xs font-bold flex items-center justify-center">
                        {cartCount}
                      </span>
                    </div>
                    <div className="text-left">
                      <p className="text-sm font-medium text-text/60">
                        {cartCount} {cartCount === 1 ? 'producto' : 'productos'}
                      </p>
                      <p className="text-lg font-bold text-text">
                        Ver Pedido
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-text/40" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Cart Drawer */}
          <CartDrawer store={demoStore} settings={demoSettings} isOpen={isStoreOpen} />

          {/* Product Modal (variantes + notas especiales) */}
          <ProductModal
            product={selectedProduct}
            isOpen={!!selectedProduct}
            onClose={() => setSelectedProduct(null)}
            onAdd={handleAddItem}
            settings={demoSettings}
            currency={storeCurrency}
          />
    </div>
  );
}

// Exportar el componente wrapper
export default function CatalogViewWrapper(props) {
  return (
    <ThemeProvider initialSettings={props.settings}>
      <CartProvider>
        <CatalogContent {...props} />
      </CartProvider>
    </ThemeProvider>
  );
}
