import { API_URL } from './env';

/** Every API error has this shape: { code, message, details }. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: unknown,
  ) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function getJson(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { Accept: 'application/json', ...init?.headers },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = isRecord(body) && typeof body.code === 'string' ? body.code : 'http_error';
    const message = isRecord(body) && typeof body.message === 'string' ? body.message : response.statusText;
    throw new ApiError(response.status, code, message, isRecord(body) ? body.details : null);
  }
  return body;
}

export type ServiceName = 'database' | 'redis' | 'storage';
export interface HealthReport {
  healthy: boolean;
  services: Record<ServiceName, boolean>;
}

const checkNames: Record<ServiceName, string> = {
  database: 'check_database',
  redis: 'check_redis',
  storage: 'check_storage',
};

/** /health answers 503 with the same body when a service is down, so read the body either way. */
export async function getHealth(): Promise<HealthReport> {
  const response = await fetch(`${API_URL}/health`, { headers: { Accept: 'application/json' } });
  const body: unknown = await response.json();
  const checks = isRecord(body) && isRecord(body.checks) ? body.checks : {};
  const healthyOf = (name: ServiceName): boolean => {
    const check = checks[checkNames[name]];
    return isRecord(check) && check.healthy === true;
  };
  return {
    healthy: isRecord(body) && body.status === 'healthy',
    services: { database: healthyOf('database'), redis: healthyOf('redis'), storage: healthyOf('storage') },
  };
}
