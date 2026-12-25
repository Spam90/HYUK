'use client';

import { motion, AnimatePresence } from 'framer-motion';
import ProductCardVariant from './ProductCardVariant';

export default function ProductGrid({ products, settings, categories, onProductClick, currency = 'USD' }) {
  const { layout } = settings;
  const { productGrid, productCardStyle, layoutType } = layout;

  if (!products || products.length === 0) {
    return (
      <div role="status" aria-live="polite" className="flex flex-col items-center justify-center py-16 text-center">
        <div className="text-6xl mb-4" aria-hidden="true">🍽️</div>
        <h3 className="text-lg font-semibold text-text/80">Sin productos disponibles</h3>
        <p className="text-sm text-text/50 mt-1">
          Pronto tendremos nuevos productos para ti
        </p>
      </div>
    );
  }

  // Función para obtener el nombre de categoría
  const getCategoryName = (categoryId) => {
    if (!categories) return '';
    const cat = categories.find(c => c.id === categoryId);
    return cat?.name || '';
  };

  // Determinar clases del grid según layoutType (con fallback a productGrid)
  const getGridClasses = () => {
    switch (layoutType) {
      case 'grid_modern':
        if (productGrid === 'grid-3-col') return 'grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 xl:grid-cols-4';
        if (productGrid === 'cards-large') return 'grid grid-cols-1 gap-5 sm:grid-cols-2';
        if (productGrid === 'list') return 'flex flex-col gap-3';
        if (productGrid === 'horizontal-scroll') return 'flex gap-4 overflow-x-auto pb-4 snap-x snap-mandatory no-scrollbar';
        return 'grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 xl:grid-cols-4';
      case 'list_compact':
        return 'flex flex-col gap-3';
      case 'menu_card':
        return 'grid grid-cols-1 gap-4';
      default:
        switch (productGrid) {
          case 'list':
            return 'flex flex-col gap-3';
          case 'grid-2-col':
            return 'grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 xl:grid-cols-4';
          case 'grid-3-col':
            return 'grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 xl:grid-cols-4';
          case 'cards-large':
            return 'grid grid-cols-1 gap-4';
          case 'horizontal-scroll':
            return 'flex gap-4 overflow-x-auto pb-4 snap-x snap-mandatory no-scrollbar';
          default:
            return 'grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 xl:grid-cols-4';
        }
    }
  };

  // Container classes for horizontal scroll
  const isHorizontal = productGrid === 'horizontal-scroll' && layoutType !== 'list_compact';

  return (
    <div className={getGridClasses()}>
      <AnimatePresence mode="popLayout">
        {products.map((product, index) => (
          <motion.div
            key={product.id}
            layout
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ 
              duration: 0.3, 
              delay: isHorizontal ? 0 : Math.min(index * 0.05, 0.3),
            }}
            className={isHorizontal ? 'snap-start shrink-0 w-64' : ''}
          >
            <ProductCardVariant
              product={product}
              categoryName={getCategoryName(product.category_id)}
              settings={settings}
              currency={currency}
              style={productCardStyle}
              onProductClick={onProductClick}
            />
          </motion.div>
        ))}
            </AnimatePresence>
    </div>
  );
}