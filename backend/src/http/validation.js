import { ApiError } from './responses.js';

export function validate(schemas) {
  return async (request, response, next) => {
    const input = {};
    for (const [source, schema] of Object.entries(schemas)) {
      const result = await schema.safeParseAsync(request[source]);
      if (!result.success) {
        throw new ApiError(400, 'VALIDATION_ERROR', `Request ${source} failed validation.`);
      }
      input[source] = result.data;
    }
    response.locals.input = input;
    next();
  };
}
