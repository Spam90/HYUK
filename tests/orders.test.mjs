/**
 * Tests para lib/orders.js — lógica PURA de pedidos (status, errores).
 *
 * Se testean SOLO las funciones puras (formatOrderStatus, getNextStatus,
 * translateOrderError, orderRpcError). Las funciones con I/O (createOrder,
 * getOrderById...) usan import lazy del cliente Supabase y no se ejecutan aquí.
 *
 * Ejecutar: npm test  (node --test)
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatOrderStatus,
  getNextStatus,
  translateOrderError,
  orderRpcError,
  createOrder,
} from '../lib/orders.js';

describe('formatOrderStatus', () => {
  it('mapea estados conocidos con label e icono', () => {
    assert.equal(formatOrderStatus('pending').label, 'Pendiente');
    assert.equal(formatOrderStatus('pending').icon, '⏳');
    assert.equal(formatOrderStatus('paid').label, 'Pagado');
    assert.equal(formatOrderStatus('preparing').label, 'En preparación');
    assert.equal(formatOrderStatus('ready').label, 'Listo para retirar');
    assert.equal(formatOrderStatus('completed').label, 'Completado');
    assert.equal(formatOrderStatus('cancelled').label, 'Cancelado');
  });

  it('estado desconocido -> fallback neutral (no colapsa la UI)', () => {
    const f = formatOrderStatus('status_custom_de_tienda');
    assert.equal(f.label, 'status_custom_de_tienda');
    assert.equal(f.icon, '📋');
  });

  it('null -> fallback neutral', () => {
    assert.equal(formatOrderStatus(null).icon, '📋');
    assert.equal(formatOrderStatus(null).label, null);
  });
});

describe('getNextStatus (máquina de estados)', () => {
  it('pending -> preparing', () => assert.equal(getNextStatus('pending'), 'preparing'));
  it('paid -> preparing', () => assert.equal(getNextStatus('paid'), 'preparing'));
  it('preparing -> completed', () => assert.equal(getNextStatus('preparing'), 'completed'));

  it('estados terminales NO son transitables (fail-fast)', () => {
    assert.equal(getNextStatus('completed'), null);
    assert.equal(getNextStatus('cancelled'), null);
    assert.equal(getNextStatus('ready'), null);
  });

  it('status inexistente/null/undefined -> null (nunca asume)', () => {
    assert.equal(getNextStatus('whatever'), null);
    assert.equal(getNextStatus(null), null);
    assert.equal(getNextStatus(undefined), null);
  });
});

describe('translateOrderError (mensajes seguros para UI)', () => {
  it('traduce códigos de negocio conocidos', () => {
    assert.equal(translateOrderError('order_not_found'), 'El pedido no existe.');
    assert.equal(translateOrderError('order_not_yours'), 'No tienes permisos sobre este pedido.');
    assert.equal(translateOrderError('invalid_order_transition'), 'Transición de estado no permitida.');
    assert.equal(translateOrderError('order_insufficient_stock'), 'Stock insuficiente para realizar esta operación.');
    assert.equal(translateOrderError('order_coupon_invalid'), 'El cupón no es válido o ya no está disponible.');
    assert.equal(translateOrderError('order_items_empty'), 'El pedido no tiene productos.');
  });

  it('código desconocido -> mensaje genérico sin filtrar el código interno', () => {
    const msg = translateOrderError('err_interno_451');
    assert.equal(msg, 'No se pudo procesar el pedido.');
  });

  it('null/undefined -> mensaje genérico', () => {
    assert.equal(translateOrderError(null), 'No se pudo procesar el pedido.');
    assert.equal(translateOrderError(undefined), 'No se pudo procesar el pedido.');
  });
});

describe('orderRpcError', () => {
  it('envuelve el error con code/status y mensaje traducido', () => {
    const err = orderRpcError({ code: 'order_not_found', message: 'raw pgrst detail' }, 'fallback');
    assert.equal(err.code, 'order_not_found');
    assert.equal(err.status, 400);
    assert.equal(err.message, 'El pedido no existe.');
  });

  it('sin code -> status null y code null', () => {
    const err = orderRpcError({ message: 'algo' });
    assert.equal(err.code, null);
    assert.equal(err.status, null);
    assert.equal(err.message, 'No se pudo procesar el pedido.');
  });

  it('status explícito se respeta', () => {
    const err = orderRpcError({ code: 'order_insufficient_stock', status: 409 }, 'fallback');
    assert.equal(err.status, 409);
    assert.equal(err.code, 'order_insufficient_stock');
  });
});


describe('createOrder — checkout público', () => {
  it('envía el pedido a la API server-side y no llama RPC desde el navegador', async () => {
    const previousFetch = globalThis.fetch;
    let requestUrl = null;
    let requestOptions = null;
    globalThis.fetch = async (url, options) => {
      requestUrl = url;
      requestOptions = options;
      return new Response(JSON.stringify({
        ok: true,
        order: { id: 'order-test-123', status: 'pending', tracking_token: 'safe-token' },
      }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    };

    try {
      const result = await createOrder({
        storeId: 'store-test-123',
        customerName: 'Cliente',
        customerPhone: '8095550101',
        paymentMethod: 'cash',
        items: [{
          id: 'product-test-1',
          quantity: 2,
          price: 999999,
          selectedOptions: [{ label: 'Grande', priceDelta: 999999 }],
        }],
      });

      assert.equal(requestUrl, '/api/orders');
      assert.equal(requestOptions.method, 'POST');
      const body = JSON.parse(requestOptions.body);
      assert.equal(body.storeId, 'store-test-123');
      assert.equal(body.items[0].id, 'product-test-1');
      assert.equal(body.items[0].quantity, 2);
      assert.equal('price' in body.items[0], false);
      assert.equal('priceDelta' in body.items[0].selectedOptions[0], false);
      assert.equal(typeof body.idempotencyKey, 'string');
      assert.ok(body.idempotencyKey.length >= 8);
      assert.deepEqual(result, {
        success: true,
        order: { id: 'order-test-123', status: 'pending', tracking_token: 'safe-token' },
      });
    } finally {
      globalThis.fetch = previousFetch;
    }
  });
});
