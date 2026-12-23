import type { APIRoute } from 'astro';
import { business } from '../business.ts';

/**
 * The address inside the QR code (public/app-qr.svg), so a printed code never has to change.
 * Opens Google Play once the app is there. iPhones, and everyone before that, get the install steps.
 */
export const GET: APIRoute = ({ request, redirect }) => {
  const iphone = /iPhone|iPad|iPod/.test(request.headers.get('user-agent') ?? '');
  const response = redirect(business.playStoreUrl && !iphone ? business.playStoreUrl : '/#app', 302);
  response.headers.set('Cache-Control', 'no-store');
  return response;
};
