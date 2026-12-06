/** Gabim HTTP me kod të qëndrueshëm për klientin dhe mesazh në shqip. */
export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, msg, details) => new HttpError(400, code, msg, details);
export const unauthorized = (code, msg) => new HttpError(401, code, msg);
export const forbidden = (code, msg) => new HttpError(403, code, msg);
export const notFound = (code, msg) => new HttpError(404, code, msg);

/** Blockchain-i nuk u arrit — dështim i mbyllur (fail-closed): asnjë qasje pa verifikim on-chain. */
export class ChainUnavailableError extends HttpError {
  constructor(cause) {
    super(503, 'CHAIN_UNAVAILABLE', 'Verifikimi on-chain nuk është i mundur për momentin. Qasja u refuzua (fail-closed).');
    this.cause = cause;
  }
}
