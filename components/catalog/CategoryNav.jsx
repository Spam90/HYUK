'use client';

import { motion } from 'framer-motion';
import { useState, useRef, useEffect } from 'react';

export default function CategoryNav({
  categories,
  activeCategory,
  onSelectCategory,
  settings
}) {
  const [indicatorStyle, setIndicatorStyle] = useState({});
  const navRef = useRef(null);
  const buttonRefs = useRef({});

  const categoryStyle = settings?.layout?.categoryStyle || 'pills-scroll';
  const primaryColor = settings?.theme?.primaryColor || '#2563EB';
  const textColor = settings?.theme?.textColor || 'currentColor';

  useEffect(() => {
    const updateIndicator = () => {
      const activeKey = activeCategory ?? 'all';
      const button = buttonRefs.current[activeKey];
      if (!button || !navRef.current) return;
      const navRect = navRef.current.getBoundingClientRect();
      const buttonRect = button.getBoundingClientRect();
      setIndicatorStyle({
        left: buttonRect.left - navRect.left + navRef.current.scrollLeft,
        width: buttonRect.width,
      });
      if (categoryStyle !== 'grid-icons') {
        button.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
    };

    updateIndicator();
    window.addEventListener('resize', updateIndicator);
    return () => window.removeEventListener('resize', updateIndicator);
  }, [activeCategory, categoryStyle]);

  if (!categories || categories.length === 0) return null;

  const isGrid = categoryStyle === 'grid-icons';
  const isUnderlined = categoryStyle === 'tabs-underlined';
  const navClasses = isGrid
    ? 'grid grid-cols-4 gap-2 px-4 py-3 sm:grid-cols-5 lg:grid-cols-6'
    : isUnderlined
      ? 'flex gap-6 overflow-x-auto no-scrollbar border-b border-secondary/10 px-4 pt-3'
      : 'flex gap-2 overflow-x-auto no-scrollbar px-4 py-3';

  return (
    <div className="sticky top-[64px] z-30 border-b border-secondary/10 bg-background/90 backdrop-blur-xl">
      <div className="relative mx-auto max-w-7xl">
        {!isGrid && !isUnderlined && (
          <motion.div
            aria-hidden="true"
            className="absolute top-3 h-9 rounded-full"
            style={{ backgroundColor: primaryColor, boxShadow: `0 5px 18px ${primaryColor}25` }}
            animate={indicatorStyle}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
          />
        )}
        <div ref={navRef} className={navClasses} role="group" aria-label="Filtrar productos por categoría">
          {/* All Categories Button */}
        <button
          type="button"
          ref={(el) => {
            if (el) buttonRefs.current['all'] = el;
          }}
          onClick={() => onSelectCategory(null)}
          aria-pressed={!activeCategory}
          className={`relative z-10 shrink-0 whitespace-nowrap text-sm font-semibold transition-colors ${
            isGrid
              ? 'flex min-h-[76px] flex-col items-center justify-center gap-2 rounded-2xl border px-2 py-3'
              : isUnderlined
                ? 'rounded-none border-b-2 px-1 pb-3 pt-2'
                : 'rounded-full px-4 py-2'
          }`}
          style={{
            backgroundColor: isGrid ? (!activeCategory ? `${primaryColor}12` : 'transparent') : (!isUnderlined && !activeCategory ? primaryColor : 'transparent'),
            borderColor: isGrid ? (!activeCategory ? `${primaryColor}55` : 'var(--secondary)') : (isUnderlined && !activeCategory ? primaryColor : 'transparent'),
            color: !activeCategory ? (isUnderlined || isGrid ? primaryColor : 'white') : textColor,
          }}
        >
          <span className="relative z-10">Todos</span>
        </button>

        {/* Category Buttons */}
        {categories.map((category) => {
          const isActive = activeCategory === category.id;

          return (
            <button
              type="button"
              key={category.id}
              ref={(el) => {
                if (el) buttonRefs.current[category.id] = el;
              }}
              onClick={() => onSelectCategory(category.id)}
              aria-pressed={isActive}
              className={`relative z-10 shrink-0 whitespace-nowrap text-sm font-semibold transition-colors ${
                isGrid
                  ? 'flex min-h-[76px] flex-col items-center justify-center gap-2 rounded-2xl border px-2 py-3'
                  : isUnderlined
                    ? 'rounded-none border-b-2 px-1 pb-3 pt-2'
                    : 'rounded-full px-4 py-2'
              }`}
              style={{
                backgroundColor: isGrid ? (isActive ? `${primaryColor}12` : 'transparent') : (!isUnderlined && isActive ? primaryColor : 'transparent'),
                borderColor: isGrid ? (isActive ? `${primaryColor}55` : 'var(--secondary)') : (isUnderlined && isActive ? primaryColor : 'transparent'),
                color: isActive ? (isUnderlined || isGrid ? primaryColor : 'white') : textColor,
              }}
            >
              <span className={`relative z-10 ${isGrid ? 'text-xl' : 'text-base'}`}>
                {category.icon || '📦'}
              </span>
              <span className={`relative z-10 ${isGrid ? 'text-center text-[11px] leading-tight' : ''}`}>{category.name}</span>
            </button>
          );
        })}
        </div>
      </div>
    </div>
  );
}
