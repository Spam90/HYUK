'use client';

import { motion } from 'framer-motion';
import { Star, Flame, Tag, ShoppingBag } from 'lucide-react';
import Image from 'next/image';
import { useState, useEffect } from 'react';
import { formatPrice } from '@/lib/whatsapp/checkout';

export default function ProductCardVariant({ 
  product, 
  style = 'modern-shadow', 
  onAddToCart,
  onProductClick,
  settings,
  currency = 'USD'
}) {
  const { theme } = settings;
  const layoutType = settings.layout?.layoutType || 'grid_modern';

  // Modos de layout
  const isListCompact = layoutType === 'list_compact';
  const isMenuCard = layoutType === 'menu_card';

  // Aplicar clases según el estilo de tarjeta seleccionado
  const getCardClasses = () => {
    if (isMenuCard) {
      return 'bg-white dark:bg-zinc-800 rounded-2xl shadow-lg shadow-black/5 flex flex-row items-stretch overflow-hidden';
    }
    if (isListCompact) {
      return 'bg-white dark:bg-zinc-800 rounded-xl shadow-sm flex flex-row items-center gap-3';
    }
    switch (style) {
      case 'minimalist':
        return 'bg-transparent shadow-none border-0';
      case 'modern-shadow':
        return 'bg-white dark:bg-zinc-800 rounded-2xl shadow-lg shadow-black/5';
      case 'compact-row':
        return 'bg-white dark:bg-zinc-800 rounded-xl shadow-sm flex flex-row items-center gap-3';
      case 'glassmorphic':
        return 'backdrop-blur-md bg-white/10 border border-white/20 rounded-2xl';
      default:
        return 'bg-white dark:bg-zinc-800 rounded-2xl shadow-lg shadow-black/5';
    }
  };

  const getBadgeConfig = (badge) => {
    switch (badge?.toLowerCase()) {
      case 'popular':
      case 'más vendido':
        return {
          icon: Flame,
          tone: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-900',
          text: 'Popular'
        };
      case 'nuevo':
        return {
          icon: Star,
          tone: 'bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-900',
          text: 'Nuevo'
        };
      case 'descuento':
      case 'oferta':
        return {
          icon: Tag,
          tone: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-900',
          text: 'Oferta'
        };
      default:
        return null;
    }
  };

  const badgeConfig = getBadgeConfig(product.badge);

  const finalPrice = Number(product.price) || 0;

  // Oferta relámpago con cuenta regresiva en tiempo real
  const [flashRemaining, setFlashRemaining] = useState(null);
  useEffect(() => {
    if (!product.flash_sale_end) {
      setFlashRemaining(null);
      return;
    }
    const endTime = new Date(product.flash_sale_end).getTime();
    const tick = () => {
      const diff = endTime - Date.now();
      if (diff <= 0) {
        setFlashRemaining(null);
        return;
      }
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setFlashRemaining(
        `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      );
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [product.flash_sale_end]);

  // Precio de la oferta relámpago (si existe precio especial vigente)
  const isFlashActive = !!flashRemaining && parseFloat(product.flash_sale_price) > 0;
  const displayPrice = isFlashActive ? parseFloat(product.flash_sale_price) : finalPrice;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ y: -4 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className={`group relative overflow-hidden border border-black/[0.045] transition-all duration-300 hover:border-black/10 hover:shadow-xl dark:border-white/[0.07] dark:hover:border-white/15 ${getCardClasses()}`}
    >
      {/* Image Container */}
      <div className={`relative overflow-hidden bg-gray-100 dark:bg-zinc-700 ${isListCompact ? 'h-24 w-24 shrink-0 rounded-xl' : isMenuCard ? 'w-28 shrink-0 self-stretch sm:w-36' : 'aspect-[4/3]'}`}>
        {product.image_url ? (
          <Image
            src={product.image_url}
            alt={product.name}
            fill
            className="object-cover transition-transform duration-500 group-hover:scale-105"
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-4xl text-gray-300 dark:text-zinc-500">
            <ShoppingBag className="h-8 w-8 stroke-[1.25]" />
          </div>
        )}

                {/* Out of Stock Overlay */}
        {!product.is_available && (
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm z-10 flex items-center justify-center">
            <div className="bg-white/90 dark:bg-zinc-800/90 px-4 py-2 rounded-full">
              <p className="text-sm font-bold text-gray-800 dark:text-gray-200">Agotado</p>
            </div>
          </div>
        )}

        {/* Low Stock Alert - "¡Solo quedan N!" (≤5) */}
        {product.is_available &&
          product.stock != null &&
          product.stock <= 5 && (
            <div className="absolute top-2 right-2 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-600/95 text-white text-[10px] font-black shadow-lg shadow-red-900/40 animate-pulse">
              <Flame className="w-3 h-3" />
              <span>¡Solo quedan {product.stock}!</span>
            </div>
          )}
      </div>

      {/* Content */}
      <div className={`flex-1 min-w-0 ${isListCompact ? 'p-3' : 'p-4'}`}>
        <div className={`${isMenuCard || isListCompact ? 'flex items-start justify-between gap-3' : ''}`}>
          <div className="min-w-0">
            {/* Badge + Name */}
            <div className="flex items-center gap-2 mb-1">
              <h3 className="min-w-0 font-semibold text-[14px] leading-snug text-gray-900 dark:text-white line-clamp-2">
                {product.name}
              </h3>
            </div>

            {/* Description - mostramos solo en menu_card y grid_modern */}
            {product.description && !isListCompact && (
              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                {product.description}
              </p>
            )}
            {badgeConfig && (
              <span className={`mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${badgeConfig.tone}`}>
                <badgeConfig.icon className="h-3 w-3" />
                {badgeConfig.text}
              </span>
            )}
          </div>

          {/* Price Block */}
          <div className={`flex shrink-0 ${isListCompact ? 'flex-col items-end' : isMenuCard ? 'flex-col items-end gap-0.5' : 'items-baseline gap-2'}`}>
            {isFlashActive && (
              <span className="text-xs text-zinc-400 line-through">
                ${finalPrice.toFixed(2)}
              </span>
            )}
            <span
              className={`font-bold tracking-tight ${isListCompact ? 'text-sm' : 'text-base'}`}
              style={{ color: isFlashActive ? '#b91c1c' : theme.primaryColor }}
            >
              {formatPrice(displayPrice, currency)}
            </span>
          </div>

          {/* Cuenta regresiva de oferta relámpago */}
          {flashRemaining && (
            <span className="mt-2 inline-flex w-fit items-center gap-1.5 rounded-full bg-red-50 px-2.5 py-1 text-[10px] font-semibold text-red-700 ring-1 ring-inset ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900">
              <Flame className="h-3 w-3" />
              {flashRemaining} restantes
            </span>
          )}
        </div>

        {/* Options Preview */}
        {product.options && product.options.length > 0 && !isListCompact && (
          <div className="flex flex-wrap gap-1.5 mt-2 mb-3">
            {product.options.slice(0, 3).map((option, idx) => (
              <span
                key={idx}
                className="px-2 py-1 rounded-lg text-[10px] font-medium bg-gray-100 dark:bg-zinc-700 text-gray-600 dark:text-gray-300"
              >
                {option.label}
              </span>
            ))}
            {product.options.length > 3 && (
              <span className="px-2 py-1 rounded-lg text-[10px] font-medium bg-gray-100 dark:bg-zinc-700 text-gray-500">
                +{product.options.length - 3}
              </span>
            )}
          </div>
        )}

        {/* Add to Cart Button - Mobile Always Visible */}
        {product.is_available && (onAddToCart || onProductClick) && (
          <motion.button
            type="button"
            aria-label={onProductClick ? 'Ver opciones del producto' : 'Agregar producto al pedido'}
            whileTap={{ scale: 0.95 }}
            onClick={() => (onProductClick || onAddToCart)(product)}
            className="
              flex items-center justify-center gap-2
              text-white text-sm font-semibold
              rounded-xl border border-transparent
              shadow-sm transition-all duration-200 hover:brightness-95 hover:shadow-md
            "
            style={{ 
              backgroundColor: theme.primaryColor,
              boxShadow: `0 3px 10px ${theme.primaryColor}22`,
              padding: isListCompact ? '0.5rem 0.85rem' : '0.7rem 1rem',
              width: isListCompact ? 'auto' : '100%',
              marginTop: isListCompact ? '0.5rem' : '0.75rem',
              fontSize: isListCompact ? '0.75rem' : '0.875rem'
            }}
          >
            <ShoppingBag className="w-4 h-4" />
            Agregar
          </motion.button>
        )}
      </div>
    </motion.div>
  );
}