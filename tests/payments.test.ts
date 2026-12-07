import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hmacSha256Matches } from "@/lib/payments/gateway";
import { getGateway, uroPay } from "@/lib/payments/uropay";

describe("payment gateway layer", () => {
  const body = '{"event":"payment.captured"}';
  const sig = createHmac("sha256", "s3cret").update(body).digest("hex");
  it("accepts a valid HMAC and rejects tampered body, wrong secret, empty secret, malformed signature", () => {
    expect(hmacSha256Matches(body, "s3cret", sig)).toBe(true);
    expect(hmacSha256Matches(body + " ", "s3cret", sig)).toBe(false);
    expect(hmacSha256Matches(body, "other", sig)).toBe(false);
    expect(hmacSha256Matches(body, "", sig)).toBe(false);
    expect(hmacSha256Matches(body, "s3cret", "zz")).toBe(false);
  });
  it("UroPay adapter is disabled and unverified: no orders, all webhooks rejected", async () => {
    expect(getGateway()).toBe(uroPay);
    expect(uroPay.verified).toBe(false);
    await expect(uroPay.createOrder({ orderId: "o", amountPaise: 2900, idempotencyKey: "k" })).rejects.toThrow(/not implemented/);
    expect(() => uroPay.verifyWebhook(body, new Headers())).toThrow(/rejected/);
  });
});
