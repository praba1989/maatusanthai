/** Turns an openapi-fetch result into data or a thrown error, for TanStack Query. */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return 'error';
}

export async function unwrap<T>(request: Promise<FetchResult<T>>): Promise<T> {
  const { data, error, response } = await request;
  // 204 means done, with nothing to send back.
  if (error !== undefined || (data === undefined && response.status !== 204)) throw new ApiFailure(response.status, errorCode(error));
  return data as T;
}
