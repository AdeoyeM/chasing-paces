export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string) => new ApiError(400, "invalid_request", message);
export const unauthorized = () => new ApiError(401, "unauthorized", "Sign in to continue");
export const notFound = (what: string) => new ApiError(404, "not_found", `${what} not found`);

export function errorResponse(error: ApiError): Response {
  return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });
}

export function route(handler: (request: Request) => Promise<Response>): (request: Request) => Promise<Response>;
export function route<Ctx>(
  handler: (request: Request, context: Ctx) => Promise<Response>,
): (request: Request, context: Ctx) => Promise<Response>;
export function route<Ctx>(handler: (request: Request, context: Ctx) => Promise<Response>) {
  return async (request: Request, context: Ctx): Promise<Response> => {
    try {
      return await handler(request, context);
    } catch (error) {
      if (error instanceof ApiError) return errorResponse(error);
      console.error(error);
      return errorResponse(new ApiError(500, "server_error", "Something went wrong"));
    }
  };
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw badRequest("Request body must be JSON");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw badRequest("Request body must be a JSON object");
  }
  return body as Record<string, unknown>;
}
