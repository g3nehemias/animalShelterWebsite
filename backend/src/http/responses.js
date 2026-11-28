export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function sendSuccess(response, data, status = 200) {
  return response.status(status).json({ success: true, data });
}

const parserErrors = new Map([
  ['entity.parse.failed', new ApiError(400, 'INVALID_JSON', 'Request body must contain valid JSON.')],
  ['entity.too.large', new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 1 MB.')],
  ['charset.unsupported', new ApiError(415, 'UNSUPPORTED_CHARSET', 'Request charset is not supported.')],
  ['encoding.unsupported', new ApiError(415, 'UNSUPPORTED_ENCODING', 'Request encoding is not supported.')],
  ['request.size.invalid', new ApiError(400, 'INVALID_BODY', 'Request body size is invalid.')],
  ['request.aborted', new ApiError(400, 'INVALID_BODY', 'Request body was interrupted.')]
]);

const internalError = new ApiError(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');

export function handleErrors(logger) {
  return (error, _request, response, _next) => {
    const problem = error instanceof ApiError ? error : parserErrors.get(error?.type) ?? internalError;
    if (problem.status >= 500) {
      logger.error({ event: 'request_error', requestId: response.locals.requestId, status: problem.status, code: problem.code });
    }

    if (response.destroyed) return;
    if (response.headersSent) {
      response.destroy();
      return;
    }
    response.set('Cache-Control', 'no-store').status(problem.status).json({
      success: false,
      error: { code: problem.code, message: problem.message }
    });
  };
}
