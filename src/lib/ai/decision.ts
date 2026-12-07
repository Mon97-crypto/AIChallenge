import { z } from "zod";

/** The ONLY actions an AI proposal may name. Anything else is rejected. */
export const ALLOWED_ACTIONS = [
  "ANALYSE_METRICS", "RESEARCH_APPROVED_SOURCE", "CREATE_PRODUCT_DRAFT", "GENERATE_SAMPLE",
  "GENERATE_PAID_ORDER", "PROPOSE_PRICE_CHANGE", "PROPOSE_NEW_CATEGORY", "DRAFT_MARKETING_CONTENT",
  "PUBLISH_APPROVED_CONTENT", "PROPOSE_MARKETING_EXPERIMENT", "RESPOND_TO_ROUTINE_SUPPORT",
  "PAUSE_UNPROFITABLE_PRODUCT", "REQUEST_FOUNDER_APPROVAL",
] as const;

/** Actions that always need a human (founder) before anything happens. */
export const ALWAYS_APPROVAL: ReadonlySet<string> = new Set([
  "PROPOSE_PRICE_CHANGE", "PROPOSE_NEW_CATEGORY", "PROPOSE_MARKETING_EXPERIMENT",
  "PUBLISH_APPROVED_CONTENT", "REQUEST_FOUNDER_APPROVAL",
]);

export const DecisionSchema = z.object({
  actionType: z.enum(ALLOWED_ACTIONS),
  objective: z.string().min(3).max(300),
  evidenceIds: z.array(z.string().max(64)).max(20),
  estimatedCostPaise: z.number().int().min(0),
  maximumCostPaise: z.number().int().min(0),
  expectedBenefit: z.string().min(3).max(300),
  successMetric: z.string().min(3).max(200),
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH"]),
  requiresApproval: z.boolean(),
  parameters: z.record(z.string(), z.unknown()),
}).strict().refine((d) => d.estimatedCostPaise <= d.maximumCostPaise, { message: "estimate exceeds maximum" });

export type Decision = z.infer<typeof DecisionSchema>;

export type Triage =
  | { ok: true; decision: Decision; needsApproval: boolean }
  | { ok: false; error: string };

/**
 * Validate an AI proposal. This is a PROPOSAL gate only: it cannot execute, spend,
 * or touch policy/mode. Unknown actions and extra fields are rejected.
 */
export function triageProposal(raw: unknown): Triage {
  const parsed = DecisionSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
  const d = parsed.data;
  const needsApproval = d.requiresApproval || d.riskLevel !== "LOW" || ALWAYS_APPROVAL.has(d.actionType);
  return { ok: true, decision: d, needsApproval };
}
