'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Image from 'next/image';
import { X, Plus, Minus, Trash2, MessageCircle, MapPin, User, Phone, CreditCard, Bike, Store, ShoppingBag, Percent, CheckCircle } from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { useTheme } from '@/components/theme/ThemeProvider';
import { formatPrice, generateWhatsAppUrl } from '@/lib/whatsapp/checkout';
import { fetchCouponByCode, calculateDiscount } from '@/lib/coupons';
import { track } from '@/lib/analytics';
import { isHomeDeliveryMethod } from '@/lib/delivery-method.mjs';

export default function CartDrawer({ store, settings, isOpen = true }) {
  const { 
    isCartOpen, 
    closeCart, 
    cartItems, 
    updateQuantity, 
    removeItem, 
    clearCart,
    cartTotal,
  } = useCart();
  const { settings: themeSettings } = useTheme();
  const { theme, whatsapp_checkout: checkoutConfig } = settings;

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [notes, setNotes] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
  const [isStripeLoading, setIsStripeLoading] = useState(false);

  // Estado de cupones
  const [couponCode, setCouponCode] = useState('');
  const [activeCoupon, setActiveCoupon] = useState(null);
  const [couponError, setCouponError] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  // Zonas de delivery dinámicas (sector + tarifa)
  const [deliveryZone, setDeliveryZone] = useState(null);
  const [deliveryFee, setDeliveryFee] = useState(0);

  // Bloquear scroll cuando el drawer está abierto
  useEffect(() => {
    if (isCartOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isCartOpen]);

  // Reset del formulario cuando se cierra
  useEffect(() => {
    if (!isCartOpen) {
      setCustomerName('');
      setCustomerPhone('');
      setCustomerAddress('');
      setDeliveryMethod('');
      setPaymentMethod('');
      setNotes('');
      setDeliveryZone(null);
      setDeliveryFee(0);
    }
  }, [isCartOpen]);

  const storeName = store?.store_name || store?.full_name || 'Mi Tienda';
  const storePhone = store?.whatsapp_number || store?.phone_whatsapp || store?.phone || '';
  const storeCurrency = store?.store_currency || settings?.store_currency || 'USD';

  // Descuento aplicado por cupón activo
  const couponDiscount = useMemo(() => {
    return activeCoupon ? calculateDiscount(activeCoupon, cartTotal) : 0;
  }, [activeCoupon, cartTotal]);

  // Total final con descuento
  const finalTotal = Math.max(cartTotal - couponDiscount, 0);

  // Zonas de delivery dinámicas (configurables vía settings.theme.deliveryZones)
  const deliveryZones = Array.isArray(settings?.theme?.deliveryZones)
    ? settings.theme.deliveryZones.filter((zone) => {
        const rawFee = zone?.fee ?? zone?.price;
        const feeText = String(rawFee ?? '');
        const fee = Number(feeText);
        return typeof zone?.label === 'string'
          && zone.label.trim().length > 0
          && /^[0-9]{1,7}(?:\.[0-9]{1,2})?$/.test(feeText)
          && Number.isFinite(fee);
      })
    : [];

  const isHomeDelivery = isHomeDeliveryMethod(deliveryMethod);
  const totalWithDelivery = isHomeDelivery ? finalTotal + deliveryFee : finalTotal;

  // Aplicar cupón
  const applyCoupon = async () => {
    const code = couponCode.trim();
    if (!code) return;

    setCouponLoading(true);
    setCouponError('');
    const result = await fetchCouponByCode(store?.id, code);

    if (result.success) {
      const minimumPurchase = Number(result.coupon.min_purchase) || 0;
      if (cartTotal < minimumPurchase) {
        setActiveCoupon(null);
        setCouponError(`La compra mínima para este cupón es ${formatPrice(minimumPurchase, storeCurrency)}.`);
        setTimeout(() => setCouponError(''), 3000);
      } else {
        setActiveCoupon(result.coupon);
        setCouponCode('');
      }
    } else {
      setActiveCoupon(null);
      setCouponError(result.error || 'Cupón no válido');
      setTimeout(() => setCouponError(''), 3000);
    }
    setCouponLoading(false);
  };

  // Quitar cupón
  const removeCoupon = () => {
    setActiveCoupon(null);
    setCouponError('');
  };

  // Generar URL de WhatsApp y guardar pedido
  const handleWhatsAppCheckout = async () => {
    if (!isOpen) {
      alert('La tienda está cerrada en este momento. Vuelve en el horario de atención 🕓');
      return;
    }
    setIsSubmitting(true);

    // Validar campos requeridos
    if (checkoutConfig.requireClientName && !customerName) {
      alert('Por favor ingresa tu nombre');
      setIsSubmitting(false);
      return;
    }
    if (checkoutConfig.askForAddress && !customerAddress) {
      alert('Por favor ingresa tu dirección');
      setIsSubmitting(false);
      return;
    }
    if (checkoutConfig.deliveryMethods?.length > 0 && !deliveryMethod) {
      alert('Por favor selecciona el tipo de entrega');
      setIsSubmitting(false);
      return;
    }
    if (isHomeDelivery && (!deliveryZones.length || !deliveryZone
      || !deliveryZones.some((zone) => zone.label === deliveryZone.label))) {
      alert(deliveryZones.length
        ? 'Por favor selecciona una zona de entrega válida.'
        : 'La tienda no tiene zonas de entrega configuradas. Contacta con la tienda.');
      setIsSubmitting(false);
      return;
    }
    if (checkoutConfig.askForPaymentMethod && !paymentMethod) {
      alert('Por favor selecciona el método de pago');
      setIsSubmitting(false);
      return;
    }

    try {
      // Registrar inicio de checkout + clic en WhatsApp (analytics) — no bloquea.
      if (store?.id) {
        track(store.id, 'checkoutStart', { total: totalWithDelivery });
        track(store.id, 'whatsappClick', { total: totalWithDelivery, coupon: activeCoupon?.code || null });
      }

      // Guardar pedido en la base de datos
      const { createOrder } = await import('@/lib/orders');
      const orderResult = await createOrder({
        storeId: store?.id,
        customerName: customerName,
        customerPhone: customerPhone.trim(),
        deliveryAddress: customerAddress,
        deliveryMethod: deliveryMethod,
        paymentMethod: paymentMethod,
        items: cartItems,
        total: totalWithDelivery,
        notes: '',
        couponCode: activeCoupon?.code || null,
        discountAmount: couponDiscount,
        deliveryZone: isHomeDelivery ? (deliveryZone?.label || '') : '',
        deliveryFee: isHomeDelivery ? deliveryFee : 0,
      });

      const orderId = orderResult.success ? orderResult.order?.id : null;

      if (!orderResult.success) {
        console.error('Error guardando pedido:', orderResult.error);
        // Continuar de todas formas para enviar por WhatsApp
      } else {
        console.log('Pedido guardado exitosamente:', orderId);
        // Registrar conversión (analytics) — no bloquea.
        if (store?.id) track(store.id, 'purchase', { orderId, total: totalWithDelivery });
      }

      // Link de seguimiento del pedido (aparece en el mensaje de WhatsApp).
      // FASE 0: incluye el token anti-enumeración cuando existe (migración 11).
      const trackingToken = orderResult.order?.tracking_token;
      const trackingLink = orderId
        ? `\n📦 *Seguimiento:* ${typeof window !== 'undefined' ? window.location.origin : ''}/pedido/${orderId}${trackingToken ? `?t=${trackingToken}` : ''}`
        : '';

      // Generar URL de WhatsApp
      const whatsappUrl = generateWhatsAppUrl({
        storeName,
        storePhone,
        cartItems,
        checkoutConfig,
        customerInfo: {
          name: customerName,
          phone: customerPhone.trim(),
          address: customerAddress,
          deliveryMethod,
          deliveryZone: isHomeDelivery ? (deliveryZone?.label || '') : '',
          deliveryFee: isHomeDelivery ? deliveryFee : 0,
          paymentMethod,
          notes: notes.trim() + trackingLink,
        },
        total: totalWithDelivery,
        coupon: activeCoupon,
        couponDiscount,
        currency: storeCurrency,
      });
      
      // Abrir WhatsApp
      window.open(whatsappUrl, '_blank');
      
      // Limpiar carrito
      clearCart();
      closeCart();
      
    } catch (error) {
      console.error('Error en checkout:', error);
      alert('Error al procesar el pedido. Por favor intenta de nuevo.');
    } finally {
      setIsSubmitting(false);
    }
    };

  // Pagar con Stripe (checkout real). Si no hay pasarela configurada,
  // el endpoint devuelve 402 y hacemos fallback graceful al WhatsApp.
  const handleStripeCheckout = async () => {
    if (!isOpen) {
      alert('La tienda está cerrada en este momento. Vuelve en el horario de atención 🕓');
      return;
    }
    if (checkoutConfig.requireClientName && !customerName) {
      alert('Por favor ingresa tu nombre');
      return;
    }
    if (checkoutConfig.askForAddress && !customerAddress) {
      alert('Por favor ingresa tu dirección');
      return;
    }
    if (checkoutConfig.deliveryMethods?.length > 0 && !deliveryMethod) {
      alert('Por favor selecciona el tipo de entrega');
      return;
    }
    if (isHomeDelivery && (!deliveryZones.length || !deliveryZone
      || !deliveryZones.some((zone) => zone.label === deliveryZone.label))) {
      alert(deliveryZones.length
        ? 'Por favor selecciona una zona de entrega válida.'
        : 'La tienda no tiene zonas de entrega configuradas. Contacta con la tienda.');
      return;
    }

    setIsStripeLoading(true);
    let orderId = null;

    try {
      if (store?.id) {
        track(store.id, 'checkoutStart', { total: totalWithDelivery, payment: 'stripe' });
      }

      // 1) Crear la orden (estado pending / payment_status pending)
      const { createOrder } = await import('@/lib/orders');
      const orderResult = await createOrder({
        storeId: store?.id,
        customerName,
        customerPhone: customerPhone.trim(),
        deliveryAddress: customerAddress,
        deliveryMethod: deliveryMethod,
        paymentMethod: 'online',
        items: cartItems,
        total: totalWithDelivery,
        notes: notes.trim(),
        couponCode: activeCoupon?.code || null,
        discountAmount: couponDiscount,
        deliveryZone: isHomeDelivery ? deliveryZone?.label || '' : '',
        deliveryFee: isHomeDelivery ? deliveryFee : 0,
        payment_provider: 'stripe',
        payment_status: 'pending',
      });

      orderId = orderResult.success ? orderResult.order?.id : null;
      if (!orderResult.success) {
        console.warn('No se pudo guardar la orden (continuamos):', orderResult.error);
      }

      // 2) Crear preferencia / checkout de Stripe
      // Nota: el tracking_token se obtendrá de la orden creada abajo y se
      // incluirá en la URL de éxito en create-preference (server-side).
      const res = await fetch('/api/checkout/create-preference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'payment',
          storeId: store?.id,
          orderId,
          currency: storeCurrency,
          description: `${storeName} · Pedido${orderId ? ' #' + orderId : ''}`.slice(0, 120),
          customer: {
            name: customerName,
            phone: customerPhone.trim(),
            address: customerAddress,
            notes: notes.trim(),
          },
        }),
      });

      const json = await res.json().catch(() => null);

      if (json?.ok && json.url) {
        // Redirigir al checkout de Stripe
        window.location.href = json.url;
        return;
      }

      // Sin pasarela o error → fallback graceful a WhatsApp
      const msg = json?.error || res.statusText || 'Pasarela no disponible';
      console.warn('[checkout] Stripe no disponible:', msg);
      alert('El pago online no está disponible en este momento. Se abrirá WhatsApp. 🛒');
      closeCart(); // el handler de WhatsApp crea su propia orden
      handleWhatsAppCheckout();
    } catch (err) {
      console.error('[checkout] Error en pago Stripe:', err);
      alert('Error iniciando el pago. Se abrirá WhatsApp. 🙏');
      closeCart();
      handleWhatsAppCheckout();
    } finally {
      setIsStripeLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {isCartOpen && (
        <>
          {/* Backdrop with blur */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md"
            onClick={closeCart}
          />

          {/* Bottom Sheet - Mobile Native Style */}
          <motion.div
            initial={{ y: '100%', opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            role="dialog"
            aria-modal="true"
            aria-label="Carrito y finalización del pedido"
            className="fixed bottom-0 left-0 right-0 z-50 flex max-h-[94dvh] flex-col overflow-hidden rounded-t-[2rem] border border-black/5 bg-white shadow-2xl dark:border-white/10 dark:bg-zinc-950 md:bottom-0 md:left-auto md:right-0 md:top-0 md:h-full md:max-h-none md:w-full md:max-w-lg md:rounded-none md:rounded-l-[2rem]"
          >
            {/* Header - Drag Handle for Mobile */}
            <div className="md:hidden flex justify-center pt-3 pb-1">
              <div className="w-12 h-1.5 bg-gray-300 dark:bg-zinc-700 rounded-full" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between border-b border-gray-100 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-zinc-950 sm:px-7">
              <div className="flex items-center gap-3">
                <div 
                  className="flex h-11 w-11 items-center justify-center rounded-2xl text-white"
                  style={{ 
                    backgroundColor: theme.primaryColor,
                    boxShadow: `0 2px 8px ${theme.primaryColor}40`
                  }}
                >
                  <ShoppingBag className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-gray-900 dark:text-white">
                    Mi carrito
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {cartItems.length} {cartItems.length === 1 ? 'producto' : 'productos'}
                  </p>
                </div>
              </div>
              <button
                onClick={closeCart}
                aria-label="Cerrar carrito"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-gray-100 transition-colors hover:bg-gray-200 dark:bg-zinc-800 dark:hover:bg-zinc-700"
              >
                <X className="w-5 h-5 text-gray-600 dark:text-gray-300" />
              </button>
            </div>

            {/* Content */}
            {cartItems.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <div className="w-20 h-20 rounded-full bg-gray-100 dark:bg-zinc-800 flex items-center justify-center mb-4">
                  <ShoppingBag className="w-10 h-10 text-gray-400" />
                </div>
                <h4 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                  Tu carrito está vacío
                </h4>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
                  Agrega productos de nuestro catálogo para hacer tu pedido
                </p>
                <button
                  onClick={closeCart}
                  className="px-6 py-3 rounded-xl text-white font-semibold shadow-lg transition-transform active:scale-95"
                  style={{ 
                    backgroundColor: theme.primaryColor,
                    boxShadow: `0 4px 12px ${theme.primaryColor}40`
                  }}
                >
                  Ver catálogo
                </button>
              </div>
            ) : (
              <>
                {/* Items List - Tiendanube Style */}
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-5 sm:px-7">
                  {cartItems.map((item) => (
                    <motion.div
                      key={item.key}
                      layout
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: -50 }}
                      className="flex gap-3 rounded-2xl border border-gray-100 bg-gray-50/80 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/80"
                    >
                      {/* Image - Square */}
                      <div className="w-20 h-20 rounded-lg overflow-hidden relative shrink-0 bg-gray-200 dark:bg-zinc-700">
                        {item.imageUrl ? (
                          <Image src={item.imageUrl} alt={item.name} fill className="object-cover" sizes="80px" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-2xl">🍽️</div>
                        )}
                      </div>

                      {/* Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1">
                            <h5 className="text-sm font-semibold text-gray-900 dark:text-white leading-tight line-clamp-2">
                              {item.name}
                            </h5>
                            {item.selectedOptions?.length > 0 && (
                              <div className="mt-1 space-y-0.5">
                                {item.selectedOptions.map((opt, idx) => (
                                  <p key={idx} className="text-xs text-gray-500 dark:text-gray-400">
                                    • {opt.label}
                                  </p>
                                ))}
                              </div>
                            )}
                            {item.notes && item.notes.trim() && (
                              <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">📝 {item.notes}</p>
                            )}
                            <p className="text-sm font-bold mt-1" style={{ color: theme.primaryColor }}>
                              {formatPrice(item.price, storeCurrency)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeItem(item.key)}
                            aria-label={`Eliminar ${item.name}`}
                            className="text-gray-400 hover:text-red-500 transition-colors p-1"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Quantity Controls - Compact Gray Box */}
                        <div className="flex items-center justify-between mt-2">
                          <div className="flex items-center gap-1 bg-white dark:bg-zinc-700 rounded-lg p-1 border border-gray-200 dark:border-zinc-600">
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.85 }}
                              onClick={() => updateQuantity(item.key, item.quantity - 1)}
                              aria-label="Disminuir cantidad"
                              className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-gray-100 dark:hover:bg-zinc-600 transition-colors"
                            >
                              <Minus className="w-3.5 h-3.5 text-gray-600 dark:text-gray-300" />
                            </motion.button>
                            <span className="text-sm font-bold text-gray-900 dark:text-white w-6 text-center">
                              {item.quantity}
                            </span>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.85 }}
                              onClick={() => updateQuantity(item.key, item.quantity + 1)}
                              aria-label="Aumentar cantidad"
                              className="w-7 h-7 rounded-md flex items-center justify-center text-white"
                              style={{ 
                                backgroundColor: theme.primaryColor,
                                boxShadow: `0 1px 4px ${theme.primaryColor}40`
                              }}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </motion.button>
                          </div>
                          <p className="text-sm font-bold text-gray-900 dark:text-white">
                            {formatPrice(item.price * item.quantity, storeCurrency)}
                          </p>
                        </div>
                      </div>
                    </motion.div>
                  ))}
                </div>

                {/* Checkout Section - Tiendanube Style */}
                <div className="max-h-[58dvh] shrink-0 space-y-4 overflow-y-auto border-t border-gray-100 bg-white px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5 dark:border-zinc-800 dark:bg-zinc-950 sm:px-7 md:max-h-[62dvh]">
                  {/* Coupon Input */}
                  <div>
                    {activeCoupon ? (
                      <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 dark:border-emerald-900 dark:bg-emerald-950/30">
                        <div className="flex items-center gap-2">
                          <Percent className="w-4 h-4 text-green-600 dark:text-green-400" />
                          <div>
                            <p className="text-xs font-bold text-green-700 dark:text-green-300">
                              Cupón aplicado: {activeCoupon.code}
                            </p>
                            <p className="text-xs text-green-600 dark:text-green-400">
                              {activeCoupon.discount_type === 'percent'
                                ? `-${parseFloat(activeCoupon.discount_value).toFixed(0)}% de descuento`
                                : `-$${parseFloat(activeCoupon.discount_value).toFixed(2)} de descuento`}
                            </p>
                          </div>
                        </div>
                        <button
                          onClick={removeCoupon}
                          className="text-xs text-green-700 dark:text-green-300 font-semibold hover:underline"
                        >
                          Quitar
                        </button>
                      </div>
                    ) : (
                      <div>
                        <div className="flex gap-2">
                          <div className="flex-1 relative">
                            <Percent className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                            <input
                              type="text"
                              value={couponCode}
                              onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                              onKeyDown={(e) => e.key === 'Enter' && applyCoupon()}
                              placeholder="Cupón de descuento"
                              className="w-full rounded-xl border border-gray-200 bg-gray-50 py-3 pl-10 pr-3 text-sm font-semibold uppercase text-gray-900 placeholder:text-gray-400 focus:border-primary/50 focus:bg-white focus:outline-none focus:ring-4 focus:ring-primary/10 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                            />
                          </div>
                          <button
                            onClick={applyCoupon}
                            disabled={couponLoading || !couponCode.trim()}
                            className="rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition-all hover:brightness-95 disabled:opacity-40"
                            style={{ backgroundColor: theme.primaryColor }}
                          >
                            {couponLoading ? '...' : 'Aplicar'}
                          </button>
                        </div>
                        {couponError && (
                          <p className="mt-1 text-xs text-red-500">{couponError}</p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Subtotal */}
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm text-gray-600 dark:text-gray-400">Subtotal</span>
                    <span className="text-lg font-bold text-gray-900 dark:text-white">
                      {formatPrice(cartTotal)}
                    </span>
                  </div>

                  {/* Descuento por cupón */}
                  {activeCoupon && couponDiscount > 0 && (
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-green-600 dark:text-green-400 flex items-center gap-1.5">
                        <CheckCircle className="w-4 h-4" />
                        Cupón {activeCoupon.code}
                      </span>
                      <span className="text-sm font-semibold text-green-600 dark:text-green-400">
                        -{formatPrice(couponDiscount)}
                      </span>
                    </div>
                  )}

                  {/* Total final */}
                  <div
                    className="flex items-center justify-between pt-3 border-t border-dashed border-gray-200 dark:border-zinc-700"
                  >
                    <span className="text-base font-bold text-gray-900 dark:text-white">Total a pagar</span>
                    <span className="text-xl font-extrabold" style={{ color: theme.primaryColor }}>
                      {formatPrice(totalWithDelivery)}
                    </span>
                  </div>

                  {/* Línea de costo de envío por zona */}
                  {isHomeDelivery && deliveryZone && deliveryFee > 0 && (
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-600 dark:text-gray-400">Envío a {deliveryZone.label}</span>
                      <span className="font-semibold text-gray-900 dark:text-white">+{formatPrice(deliveryFee)}</span>
                    </div>
                  )}

                  {/* Zonas de delivery dinámicas */}
                  {isHomeDelivery && (
                    <div className="bg-gray-50 dark:bg-zinc-800/50 rounded-xl p-3 border border-gray-200 dark:border-zinc-800">
                      <p className="text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2 flex items-center gap-1.5">
                        <Bike className="w-3.5 h-3.5" /> Zona de envío
                      </p>
                      {deliveryZones.length > 0 ? (
                        <select
                          value={deliveryZone?.label || ''}
                          onChange={(e) => {
                            const zone = deliveryZones.find((z) => z.label === e.target.value);
                            setDeliveryZone(zone || null);
                            setDeliveryFee(zone ? Number(zone.fee ?? zone.price) : 0);
                          }}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-primary/50"
                        >
                          <option value="">Selecciona tu zona</option>
                          {deliveryZones.map((z, i) => (
                            <option key={i} value={z.label}>{z.label} - {formatPrice(Number(z.fee ?? z.price))}</option>
                          ))}
                        </select>
                      ) : (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                          La tienda todavía no configuró zonas de entrega. Selecciona retiro en local.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Shipping Notice */}
                  <div className="flex items-start gap-2 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg border border-blue-100 dark:border-blue-800">
                    <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
                    <p className="text-xs text-blue-800 dark:text-blue-300">
                      El costo de envío se calculará al finalizar la compra
                    </p>
                  </div>

                  {/* Customer Name */}
                  {checkoutConfig.requireClientName && (
                    <div className="flex items-center gap-3 bg-gray-50 dark:bg-zinc-800/50 rounded-xl p-3 border border-gray-200 dark:border-zinc-800">
                      <div className="w-9 h-9 rounded-lg bg-gray-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                        <User className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                      </div>
                      <input
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Tu nombre *"
                        className="flex-1 bg-transparent text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Customer Phone (opcional — alimenta el pedido y el CRM) */}
                  {checkoutConfig.requireClientName && (
                    <div className="flex items-center gap-3 bg-gray-50 dark:bg-zinc-800/50 rounded-xl p-3 border border-gray-200 dark:border-zinc-800">
                      <div className="w-9 h-9 rounded-lg bg-gray-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                        <Phone className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                      </div>
                      <input
                        type="tel"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="Tu teléfono (opcional)"
                        className="flex-1 bg-transparent text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Delivery Method */}
                  {checkoutConfig.deliveryMethods?.length > 0 && (
                    <div className="bg-gray-50 dark:bg-zinc-800/50 rounded-xl p-3 border border-gray-200 dark:border-zinc-800">
                      <p className="text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">
                        Tipo de entrega
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {checkoutConfig.deliveryMethods.map((method) => {
                          const isSelected = deliveryMethod === method;
                          return (
                            <button
                              key={method}
                              onClick={() => setDeliveryMethod(method)}
                              className={`
                                flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium
                                transition-all duration-200
                              `}
                              style={isSelected ? { 
                                backgroundColor: theme.primaryColor,
                                color: 'white'
                              } : {
                                backgroundColor: 'white',
                                color: 'gray',
                                border: '1px solid #e5e7eb'
                              }}
                            >
                              {method}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Address */}
                  {checkoutConfig.askForAddress && (
                    <div className="flex items-center gap-3 bg-gray-50 dark:bg-zinc-800/50 rounded-xl p-3 border border-gray-200 dark:border-zinc-800">
                      <div className="w-9 h-9 rounded-lg bg-gray-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                      </div>
                      <input
                        type="text"
                        value={customerAddress}
                        onChange={(e) => setCustomerAddress(e.target.value)}
                        placeholder="Dirección de entrega *"
                        className="flex-1 bg-transparent text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Payment Method */}
                  {checkoutConfig.askForPaymentMethod && (
                    <div className="bg-gray-50 dark:bg-zinc-800/50 rounded-xl p-3 border border-gray-200 dark:border-zinc-800">
                      <p className="text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">
                        Método de pago
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {checkoutConfig.paymentOptions?.map((method) => {
                          const isSelected = paymentMethod === method;
                          return (
                            <button
                              key={method}
                              onClick={() => setPaymentMethod(method)}
                              className={`
                                px-3 py-1.5 rounded-lg text-xs font-medium
                                transition-all duration-200
                              `}
                              style={isSelected ? { 
                                backgroundColor: theme.primaryColor,
                                color: 'white'
                              } : {
                                backgroundColor: 'white',
                                color: 'gray',
                                border: '1px solid #e5e7eb'
                              }}
                            >
                              {method}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Additional Notes */}
                  <div className="bg-gray-50 dark:bg-zinc-800/50 rounded-xl p-3 border border-gray-200 dark:border-zinc-800">
                    <p className="text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">
                      Notas adicionales (opcional)
                    </p>
                    <textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Ej: Sin cebolla, llamar al llegar, etc."
                      rows="2"
                      className="w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 focus:outline-none focus:border-primary/50 resize-none"
                    />
                  </div>

                                      {/* Stripe Button - real checkout (graceful fallback to WhatsApp) */}
                   <motion.button
                     whileTap={{ scale: 0.98 }}
                     onClick={handleStripeCheckout}
                     disabled={isStripeLoading || isSubmitting || !isOpen}
                     className="flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white py-3.5 text-sm font-semibold text-gray-800 shadow-sm transition-colors hover:bg-gray-50 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100 dark:hover:bg-zinc-800"
                   >
                     {isStripeLoading ? (
                       <span className="animate-pulse">Redirigiendo al pago…</span>
                     ) : (
                       <>
                         <CreditCard className="w-5 h-5" />
                         <span>Pagar con tarjeta (Stripe)</span>
                       </>
                     )}
                   </motion.button>

                   {/* WhatsApp Button - High Impact */}
                   <motion.button
                     whileTap={{ scale: 0.98 }}
                     onClick={handleWhatsAppCheckout}
                     disabled={isSubmitting || !isOpen}
                     className="flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-base font-bold text-white shadow-lg transition-all hover:brightness-95 disabled:opacity-60"
                     style={{ 
                       backgroundColor: '#25D366',
                       boxShadow: '0 8px 22px rgba(37, 211, 102, 0.2)',
                     }}
                   >
                     {isSubmitting ? (
                       <span className="animate-pulse">Procesando...</span>
                     ) : (
                       <>
                         <MessageCircle className="w-6 h-6" />
                         <span>{isOpen ? 'Finalizar compra por WhatsApp' : 'Tienda cerrada en este momento'}</span>
                       </>
                     )}
                   </motion.button>
                </div>
              </>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}