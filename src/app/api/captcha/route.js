import { NextResponse } from 'next/server';
import { buildCaptchaSvg, createCaptchaToken, generateCaptchaCode } from '@/lib/captcha';
import { checkRateLimit } from '@/lib/rate-limit';

export async function GET(request) {
  try {
    // Rate limit: maksimal 30 permintaan captcha / menit per IP
    const rl = await checkRateLimit(request, { max: 30, windowMs: 60_000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, pesan: 'Terlalu banyak permintaan captcha. Coba lagi nanti.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec || 60) } }
      );
    }

    const code = generateCaptchaCode(); // 6 karakter
    const token = createCaptchaToken(code);
    const svg = buildCaptchaSvg(code);
    const image = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

    return NextResponse.json(
      {
        success: true,
        data: {
          token,
          image,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Generate captcha error:', error);
    return NextResponse.json({ success: false, pesan: 'Gagal membuat captcha' }, { status: 500 });
  }
}
