'use client';

import { motion } from 'framer-motion';
import { Store, MapPin, Phone, Clock, ChevronDown, X, Share2 } from 'lucide-react';
import { useState } from 'react';
import ThemeToggle from '@/components/theme/ThemeToggle';

export default function HeaderVariant({  
  store, 
  settings, 
  style = 'banner-large',
  storeUrl = ''
}) {
  const { theme, banner } = settings;
  const [isVisible, setIsVisible] = useState(true);

  // Compartir tienda: Web Share API nativa con fallback a portapapeles
  const handleShare = async () => {
    const url = storeUrl || (typeof window !== 'undefined' ? window.location.href : '');
    const shareTitle = store?.business_name || store?.store_name || 'Mi Tienda';
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: shareTitle, url });
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        alert('🔗 Link de tu tienda copiado al portapapeles');
      }
    } catch (e) {
      // El usuario canceló el share nativo: no romper la UI
      console.warn('[Share]', e);
    }
  };

  const headerStyles = {
    'minimal': {
      container: 'relative bg-white/80 dark:bg-zinc-900/80 backdrop-blur-xl border-b border-gray-200/50 dark:border-zinc-800/50',
      content: 'max-w-7xl mx-auto px-4 py-4',
    },
    'banner-large': {
      container: 'relative isolate overflow-hidden bg-zinc-950',
      content: 'relative z-10 mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20 lg:py-24',
    },
    'centered-logo': {
      container: 'relative bg-white/80 dark:bg-zinc-900/80 backdrop-blur-xl border-b border-gray-200/50 dark:border-zinc-800/50',
      content: 'max-w-7xl mx-auto px-4 py-6 text-center',
    },
    'floating-card': {
      container: 'relative px-4 pt-8',
      content: 'max-w-7xl mx-auto',
    }
  };

  const currentStyle = headerStyles[style] || headerStyles['banner-large'];

  return (
    <header className={currentStyle.container}>
      {/* Top Promotional Bar - Tiendanube Style */}
      {banner?.showAnnouncementBar && banner?.announcementText && isVisible && (
        <div 
          className="relative overflow-hidden"
          style={{ 
            backgroundColor: theme.primaryColor,
            color: 'white'
          }}
        >
          <div className="relative py-2.5 px-4">
            <motion.div
              initial={{ y: -20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              className="flex items-center justify-center gap-2 text-sm font-medium"
            >
              <span className="inline-block w-2 h-2 bg-white rounded-full animate-pulse" />
              <p className="text-center">
                {banner.announcementText}
              </p>
            </motion.div>
          </div>
        </div>
      )}

      {/* Background Banner with Gradient Overlay */}
      {style === 'banner-large' && banner?.imageUrl && (
        <div className="absolute inset-0">
          <div 
            className="absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url(${banner.imageUrl})` }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/65 via-black/55 to-black/85" />
        </div>
      )}

      {/* Content */}
      <div className={currentStyle.content}>
        {/* Minimal Style */}
        {style === 'minimal' && (
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div 
                className="w-12 h-12 rounded-2xl flex items-center justify-center text-white shadow-lg"
                style={{ 
                  backgroundColor: theme.primaryColor,
                  boxShadow: `0 4px 12px ${theme.primaryColor}40`
                }}
              >
                <Store className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-gray-900 dark:text-white">
                  {store?.business_name || store?.store_name || 'Mi Tienda'}
                </h1>
                {store?.tagline && (
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {store.tagline}
                  </p>
                )}
              </div>
            </div>

            {store?.phone_whatsapp && (
              <a
                href={`https://wa.me/${store.phone_whatsapp.replace(/[^0-9]/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-green-500 text-white text-sm font-medium shadow-lg hover:shadow-xl transition-all"
              >
                <Phone className="w-4 h-4" />
                Contactar
              </a>
            )}
          </div>
        )}

        {/* Banner Large Style */}
        {style === 'banner-large' && (
          <div className="mx-auto max-w-3xl text-center text-white">
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              className="inline-block mb-4"
            >
              <div 
                className="mx-auto flex h-20 w-20 items-center justify-center overflow-hidden rounded-[1.65rem] border border-white/15 bg-white/10 text-white shadow-2xl backdrop-blur-sm"
                style={{ 
                  backgroundColor: theme.primaryColor,
                  boxShadow: `0 8px 24px ${theme.primaryColor}60`
                }}
              >
                {store?.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={store.logo_url} alt={`Logo de ${store?.business_name || store?.store_name || 'la tienda'}`} className="h-full w-full object-cover" />
                ) : (
                  <Store className="h-9 w-9" />
                )}
              </div>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="mb-3 text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl"
            >
              {store?.business_name || store?.store_name || 'Mi Tienda'}
            </motion.h1>

            {store?.tagline && (
              <motion.p
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="mx-auto mb-6 max-w-2xl text-base leading-relaxed text-white/75 sm:text-lg"
              >
                {store.tagline}
              </motion.p>
            )}


          </div>
        )}

        {/* Centered Logo Style */}
        {style === 'centered-logo' && (
          <div className="flex flex-col items-center">
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="mb-3"
            >
              <div 
                className="w-16 h-16 rounded-3xl flex items-center justify-center text-white shadow-xl"
                style={{ 
                  backgroundColor: theme.primaryColor,
                  boxShadow: `0 8px 24px ${theme.primaryColor}40`
                }}
              >
                <Store className="w-8 h-8" />
              </div>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="text-2xl font-bold text-gray-900 dark:text-white mb-1"
            >
              {store?.business_name || store?.store_name || 'Mi Tienda'}
            </motion.h1>

            {store?.tagline && (
              <motion.p
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="text-sm text-gray-600 dark:text-gray-400"
              >
                {store.tagline}
              </motion.p>
            )}
          </div>
        )}

        {/* Floating Card Style */}
        {style === 'floating-card' && (
          <div className="flex justify-center -mt-16">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="inline-flex items-center gap-4 px-6 py-4 bg-white/90 dark:bg-zinc-800/90 backdrop-blur-xl rounded-3xl shadow-2xl border border-white/20"
            >
              <div 
                className="w-14 h-14 rounded-2xl flex items-center justify-center text-white shadow-lg"
                style={{ 
                  backgroundColor: theme.primaryColor,
                  boxShadow: `0 4px 12px ${theme.primaryColor}40`
                }}
              >
                <Store className="w-7 h-7" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-gray-900 dark:text-white">
                  {store?.business_name || store?.store_name || 'Mi Tienda'}
                </h1>
                {store?.tagline && (
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {store.tagline}
                  </p>
                )}
              </div>
            </motion.div>
          </div>
        )}
            </div>

      {/* Theme toggle (light/dark) - fixed corner, covers every header style */}
      <div className="absolute top-4 right-4 z-20 flex items-center gap-1.5">
        <button
          onClick={handleShare}
          title="Compartir tienda"
          aria-label="Compartir tienda"
          className="w-9 h-9 rounded-full bg-white/80 dark:bg-zinc-800/80 backdrop-blur-md border border-gray-200 dark:border-zinc-700 flex items-center justify-center text-gray-600 dark:text-gray-300 hover:scale-105 hover:bg-white dark:hover:bg-zinc-700 transition-all"
        >
          <Share2 className="w-4 h-4" />
        </button>
        <ThemeToggle size="sm" variant="ghost" />
      </div>
    </header>
  );
}