import { HttpError } from '../utils/errors.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Rruga nuk ekziston.' } });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  let status = err.status || err.statusCode || 500;
  let code = err.code || 'INTERNAL_ERROR';
  let message = err.message;

  if (err.type === 'entity.parse.failed') {
    status = 400;
    code = 'INVALID_JSON';
    message = 'Trupi i kërkesës nuk është JSON i vlefshëm.';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'Trupi i kërkesës është shumë i madh.';
  } else if (!(err instanceof HttpError) && status >= 500 && code !== 'NONCE_CAPACITY') {
    // Mos zbulo kurrë detaje të brendshme te klienti.
    console.error('[error]', err);
    code = 'INTERNAL_ERROR';
    message = 'Gabim i brendshëm i serverit.';
  }

  if (err.code === 'CHAIN_UNAVAILABLE') console.error('[chain] RPC dështoi:', err.cause?.message ?? err.cause);

  const body = { error: { code, message } };
  if (err.details) body.error.details = err.details;
  res.status(status).json(body);
}
