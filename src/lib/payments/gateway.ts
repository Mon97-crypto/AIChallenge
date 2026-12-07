import { createHmac, timingSafeEqual } from "node:crypto";
import type { Paise } from "../money";

export interface CreateOrderInput { orderId: string; amountPaise: Paise; idempotencyKey: string }
export interface CreatedOrder { gatewayOrderId: string; checkoutUrl?: string }
export interface VerifiedPaymentEvent {
  gatewayEventId: string;          // unique per gateway event => replay/duplicate protection
  gatewayPaymentId: string;
  orderId: string;
  amountPaise: Paise;
  status: "CAPTURED" | "FAILED" | "REFUNDED";
}

/** Gateway-agnostic contract. Adapters must verify signatures on the RAW body and never trust client redirects. */
export interface PaymentGateway {
  readonly name: string;
  readonly verified: boolean; // true only once exercised against the provider's real sandbox
  createOrder(input: CreateOrderInput): Promise<CreatedOrder>;
  verifyWebhook(rawBody: string, headers: Headers): VerifiedPaymentEvent;
}

export class GatewayDisabledError extends Error {
  constructor(msg: string) { super(msg); this.name = "GatewayDisabledError"; }
}

/** Constant-time HMAC-SHA256 hex check, usable by any adapter once the provider's signing scheme is confirmed. */
export function hmacSha256Matches(rawBody: string, secret: string, providedHex: string): boolean {
  if (!secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  let provided: Buffer;
  try { provided = Buffer.from(providedHex, "hex"); } catch { return false; }
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}
