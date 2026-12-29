import { z } from "zod";
import { LabelGroup } from "@shared/types";
import { LabelValidation } from "@shared/validations";
import { BaseSchema } from "../schema";

const LabelNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(LabelValidation.maxNameLength);

/** The labels assigned to a document or collection. */
export const LabelIdsSchema = z
  .array(z.uuid())
  .transform((ids) => Array.from(new Set(ids)))
  .refine((ids) => ids.length <= LabelValidation.maxPerModel, {
    error: `Must be ${LabelValidation.maxPerModel} or fewer labels`,
  });

export const LabelsListSchema = BaseSchema;

export type LabelsListReq = z.infer<typeof LabelsListSchema>;

export const LabelsCreateSchema = BaseSchema.extend({
  body: z.object({
    /** The name of the label */
    name: LabelNameSchema,
    /** The kind of label */
    group: z.enum(LabelGroup),
  }),
});

export type LabelsCreateReq = z.infer<typeof LabelsCreateSchema>;

export const LabelsUpdateSchema = BaseSchema.extend({
  body: z.object({
    /** ID of the label to rename */
    id: z.uuid(),
    /** The new name of the label */
    name: LabelNameSchema,
  }),
});

export type LabelsUpdateReq = z.infer<typeof LabelsUpdateSchema>;

export const LabelsDeleteSchema = BaseSchema.extend({
  body: z.object({
    /** ID of the label to delete */
    id: z.uuid(),
  }),
});

export type LabelsDeleteReq = z.infer<typeof LabelsDeleteSchema>;
