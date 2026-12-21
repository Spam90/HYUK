import { GoogleGenerativeAI } from '@google/generative-ai';
import { hasAiFeatureAccess, aiUpgradeError } from '@/lib/ai-guard';
import { RateLimiters, rateLimitResponse } from '@/lib/rate-limit';
import { MAX_AI_TEXT_BODY_BYTES, readBoundedJsonBody } from '@/lib/ai-request-validation.mjs';

export async function POST(request) {
  try {
    // Endpoint protegido: solo usuarios autenticados (admin)
    const { createClient } = await import('@/lib/supabase/server');
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return Response.json({ error: 'No autorizado' }, { status: 401 });
    }

    // Generar descripciones con IA es beneficio Pro o trial activo (regla v2)
    if (!(await hasAiFeatureAccess(supabase, user.id))) {
      return aiUpgradeError();
    }

    const parsedBody = await readBoundedJsonBody(request, MAX_AI_TEXT_BODY_BYTES);
    if (!parsedBody.ok) {
      return Response.json(
        { error: parsedBody.status === 413 ? 'La solicitud es demasiado grande' : 'Solicitud JSON no válida' },
        { status: parsedBody.status }
      );
    }
    const { productName } = parsedBody.value;

    if (!productName || typeof productName !== 'string') {
      return Response.json({ error: 'El nombre del producto es requerido' }, { status: 400 });
    }

    // Rate limit por usuario autenticado (endpoint de coste).
    const rl = RateLimiters.aiText.check(`user:${user.id}`);
    if (!rl.ok) return rateLimitResponse(rl.retryAfter);

    // Límite de longitud para evitar prompts abusivos.
    if (productName.length > 200) {
      return Response.json({ error: 'El nombre del producto es demasiado largo (máx 200 caracteres)' }, { status: 400 });
    }

    // Verificar API key
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.error('[ai] GEMINI_API_KEY no está configurada (Vercel env)');
      return Response.json(
        { error: 'La IA no está habilitada: falta configurar GEMINI_API_KEY en el entorno del servidor.' },
        { status: 500 }
      );
    }

    const genAI = new GoogleGenerativeAI(apiKey);
    let model;
    try {
      model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
    } catch (modelErr) {
      console.error('[ai] Modelo no disponible:', modelErr?.message);
      return Response.json(
        { error: 'No se pudo inicializar el modelo de IA. Contacta al administrador.' },
        { status: 500 }
      );
    }

    const prompt = `
Actúa como un experto en marketing de comercio electrónico.
Escribe una descripción de producto vendedora y persuasiva en español para el siguiente producto:

Producto: "${productName}"

Instrucciones:
- Escribe una descripción de 1-2 párrafos (máximo 150 palabras)
- Destaca los beneficios y características clave
- Usa un tono cercano y profesional
- Incluye un llamado a la acción implícito
- No inventes características específicas que no se puedan inferir del nombre
- Enfócate en lo que un cliente buscaría al leer la descripción
`;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    const text = response.text();

    return Response.json({ success: true, description: text.trim() });
  } catch (error) {
    console.error('Error en generate-description API:', error);
    return Response.json(
      { error: 'Error al generar la descripción con IA.' },
      { status: 500 }
    );
  }
}