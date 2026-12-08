import { NextRequest, NextResponse } from 'next/server';
import {
  buildProductExtractionPrompt,
  extractJsonFromModelText,
  normalizeExtractedProduct,
} from '@/lib/productExtractorUtils';

interface ImageInput {
  base64: string;
  mimeType: string;
}

async function verifyFirebaseAdminToken(idToken: string): Promise<boolean> {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey || !idToken) return false;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) return false;
    const data = await res.json();
    return Array.isArray(data?.users) && data.users.length > 0;
  } catch {
    return false;
  }
}

async function callGeminiGenerateContent(params: {
  apiKey: string;
  model: string;
  parts: Record<string, unknown>[];
  useGoogleSearch: boolean;
}) {
  const { apiKey, model, parts, useGoogleSearch } = params;
  const generationConfig: Record<string, unknown> = {
    temperature: 0.1,
  };
  if (!useGoogleSearch) {
    generationConfig.responseMimeType = 'application/json';
  }

  const body: Record<string, unknown> = {
    contents: [{ role: 'user', parts }],
    generationConfig,
  };
  if (useGoogleSearch) {
    body.tools = [{ google_search: {} }];
  }

  return await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
}

export async function POST(req: NextRequest) {
  try {
    // 1. Verify Admin Firebase Auth Token
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const isValidUser = await verifyFirebaseAdminToken(token);
    if (!isValidUser) {
      return NextResponse.json(
        { error: 'UNAUTHORIZED', message: 'Admin authentication required.' },
        { status: 401 }
      );
    }

    // 2. Check Gemini API Key
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    if (!geminiKey) {
      return NextResponse.json(
        {
          error: 'GEMINI_API_KEY_MISSING',
          message:
            'GEMINI_API_KEY is not configured. Add your free Google AI Studio key to .env.local and restart the server.',
        },
        { status: 503 }
      );
    }

    // 3. Parse Payload
    const body = (await req.json()) as {
      images?: ImageInput[];
      hintName?: string;
      existingSubcategories?: string[];
    };

    const images = Array.isArray(body.images) ? body.images.slice(0, 3) : [];
    const hintName = typeof body.hintName === 'string' ? body.hintName.trim() : '';
    const existingSubcategories = Array.isArray(body.existingSubcategories)
      ? body.existingSubcategories.filter((s) => typeof s === 'string')
      : [];

    if (images.length === 0 && !hintName) {
      return NextResponse.json(
        { error: 'BAD_REQUEST', message: 'Provide at least 1 product image or a product name hint.' },
        { status: 400 }
      );
    }

    const prompt = buildProductExtractionPrompt(existingSubcategories, hintName || undefined);
    const parts: Record<string, unknown>[] = [{ text: prompt }];

    for (const img of images) {
      if (!img.base64 || !img.mimeType) continue;
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.base64,
        },
      });
    }

    // 4. Call Gemini with resilient fallback
    const candidateModels = Array.from(
      new Set(
        [
          process.env.GEMINI_MODEL?.trim(),
          'gemini-flash-latest',
          'gemini-flash-lite-latest',
          'gemini-3.5-flash-lite',
          'gemini-3.8-flash',
        ].filter((m): m is string => Boolean(m))
      )
    );

    const searchModes = process.env.GEMINI_ENABLE_SEARCH === 'true' ? [true, false] : [false];

    let lastErrorMessage = 'Gemini API request failed.';
    let lastStatus = 500;
    let rawModelText = '';

    for (const model of candidateModels) {
      for (const useGoogleSearch of searchModes) {
        const res = await callGeminiGenerateContent({
          apiKey: geminiKey,
          model,
          parts,
          useGoogleSearch,
        });

        if (res.ok) {
          const data = await res.json();
          const candidateParts = data?.candidates?.[0]?.content?.parts;
          if (Array.isArray(candidateParts)) {
            rawModelText = candidateParts
              .map((p: { text?: string }) => p.text || '')
              .join('\n')
              .trim();
          }
          if (rawModelText) break;
        }

        const errData = await res.json().catch(() => ({}));
        lastStatus = res.status;
        lastErrorMessage = errData?.error?.message || `Gemini API returned status ${res.status}`;

        // Invalid API key -> report clearly
        if (res.status === 400 && /api key/i.test(lastErrorMessage)) {
          return NextResponse.json(
            { error: 'INVALID_API_KEY', message: 'Invalid GEMINI_API_KEY. Please verify your key in .env.local.' },
            { status: 400 }
          );
        }

        // If model itself is 404, break inner loop to try next model
        if (res.status === 404) {
          break;
        }
      }

      if (rawModelText) break;
    }

    if (!rawModelText) {
      if (lastStatus === 429) {
        return NextResponse.json(
          {
            error: 'RATE_LIMITED',
            message: 'Gemini Free Tier rate limit reached. Wait ~30–60 seconds and try again.',
          },
          { status: 429 }
        );
      }
      return NextResponse.json(
        { error: 'EXTRACTION_FAILED', message: lastErrorMessage },
        { status: lastStatus >= 400 && lastStatus < 600 ? lastStatus : 500 }
      );
    }

    const parsedJson = extractJsonFromModelText(rawModelText);
    const product = normalizeExtractedProduct(parsedJson, existingSubcategories);

    return NextResponse.json({ product });
  } catch (err: unknown) {
    console.error('[extract-from-image] error:', err);
    return NextResponse.json(
      {
        error: 'INTERNAL_ERROR',
        message: err instanceof Error ? err.message : 'Unexpected server error while scanning product.',
      },
      { status: 500 }
    );
  }
}
