import { z } from "zod";

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** A document id: any string by default, or one of the known ids when they are given. */
function docId(ids?: string[]) {
  const [first, ...rest] = ids ?? [];
  return first === undefined ? z.string() : z.enum([first, ...rest]);
}

const sourceOf = (ids?: string[]) => z.object({ docId: docId(ids), section: z.string(), quote: z.string() }).strict();

export const operationOf = (ids?: string[]) => z
  .object({
    kind: z.enum(["replace", "delete", "add"]),
    targetDocId: docId(ids),
    targetSection: z.string(),
    effectiveDate: iso,
    section: z.string(),
    quote: z.string(),
  })
  .strict();

export const amendmentOutputOf = (ids?: string[]) => z.object({ operations: z.array(operationOf(ids)) }).strict();

export const findingOf = (ids?: string[]) => z
  .object({
    docId: docId(ids),
    section: z.string(),
    quote: z.string(),
    verdict: z.enum(["possible_conflict", "not_sure"]),
    reason: z.string(),
    related: sourceOf(ids).optional(),
    deadline: z
      .object({
        anchor: iso,
        anchorSource: z.union([sourceOf(ids), z.literal("decision")]),
        amount: z.number(),
        unit: z.enum(["days", "months", "business_days"]),
        direction: z.enum(["before", "after"]),
      })
      .strict()
      .optional(),
    amount: z
      .object({ limit: z.number(), limitKind: z.enum(["max", "min"]), currency: z.string(), value: z.number() })
      .strict()
      .optional(),
  })
  .strict();

export const decisionOutputOf = (ids?: string[]) => z.object({ findings: z.array(findingOf(ids)) }).strict();

export type AmendmentOutput = z.infer<ReturnType<typeof amendmentOutputOf>>;
export type DecisionOutput = z.infer<ReturnType<typeof decisionOutputOf>>;

export function jsonSchema(schema: z.ZodType): string {
  return JSON.stringify(z.toJSONSchema(schema, { target: "draft-07" }));
}
