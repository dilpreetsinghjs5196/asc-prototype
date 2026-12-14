// Validates responses from the payment posting RPCs (migration 180). The UI may report a
// posting as successful ONLY when this returns: any transport error, missing body or
// ok !== true throws, so callers never show success for an unconfirmed write.

export class PaymentPostingError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'PaymentPostingError';
    this.code = code || 'PAYMENT_NOT_CONFIRMED';
  }
}

const FRIENDLY = {
  AUTHENTICATION_REQUIRED: 'Sign in again to post payments.',
  CASE_NOT_FOUND_OR_NOT_AUTHORIZED: 'Case not found, or you are not a member of its facility.',
  PAYMENT_POSTING_NOT_PERMITTED_FOR_ROLE: 'Your role cannot post payments.',
  CORRECTION_REQUEST_NOT_PERMITTED_FOR_ROLE: 'Your role cannot request payment corrections.',
  APPROVAL_NOT_PERMITTED_FOR_ROLE: 'Only facility administrators or the CFO can approve corrections.',
  SEGREGATION_OF_DUTIES: 'A correction must be approved by someone other than the requester.',
  CASE_STATUS_NOT_POSTABLE: 'Payments cannot be posted against this case status.',
  DUPLICATE_PAYMENT_REFERENCE: 'This payment (same reference, amount and date) is already posted.',
  IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD: 'Submission conflicts with an earlier posting; refresh and retry.',
  ENTRY_ALREADY_REVERSED: 'This entry has already been reversed.',
  CLAIM_CASE_MISMATCH: 'The selected claim does not belong to this case.',
};

export function describePaymentError(message = '') {
  const code = Object.keys(FRIENDLY).find((k) => String(message).includes(k));
  return { code: code || 'PAYMENT_FAILED', message: code ? FRIENDLY[code] : String(message || 'Payment posting failed.') };
}

/** Throws unless the RPC confirmed the write. Returns the server payload. */
export function assertPaymentConfirmed(data, error) {
  if (error) {
    const { code, message } = describePaymentError(error.message || error.details || error.hint || error.code);
    throw new PaymentPostingError(message, code);
  }
  if (!data || typeof data !== 'object' || data.ok !== true) {
    throw new PaymentPostingError('The server did not confirm the posting. Nothing is shown as posted.', 'PAYMENT_NOT_CONFIRMED');
  }
  return data;
}

export function newIdempotencyKey(prefix = 'pay') {
  const rnd = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${rnd}`;
}
