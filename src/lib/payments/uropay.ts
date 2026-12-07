import { GatewayDisabledError, type PaymentGateway } from "./gateway";

/**
 * UroPay adapter — INTENTIONALLY DISABLED.
 * UroPay's official API documentation could not be reached from the build environment, so endpoints,
 * authentication, order payload and webhook signature scheme are UNVERIFIED and deliberately not guessed.
 * To enable: read UroPay's official docs, implement createOrder/verifyWebhook below, add tests against a
 * sandbox/test account, then set `verified = true` and have the founder approve SANDBOX use.
 */
export const uroPay: PaymentGateway = {
  name: "uropay",
  verified: false,
  async createOrder() {
    throw new GatewayDisabledError("UroPay adapter is not implemented/verified yet; checkout stays disabled.");
  },
  verifyWebhook() {
    throw new GatewayDisabledError("UroPay webhook verification is not implemented; all webhooks are rejected.");
  },
};

export function getGateway(): PaymentGateway {
  const g = (process.env.PAYMENT_GATEWAY ?? "uropay").toLowerCase();
  if (g === "uropay") return uroPay;
  throw new GatewayDisabledError(`unknown payment gateway "${g}"`);
}
