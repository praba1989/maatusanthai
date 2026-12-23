const apiUrl: unknown = import.meta.env.VITE_API_URL;

if (typeof apiUrl !== 'string' || apiUrl === '') {
  throw new Error('VITE_API_URL is not set. Add it to the .env file at the repository root.');
}

export const API_URL = apiUrl.replace(/\/$/, '');
