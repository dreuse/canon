import { isEmpty } from "es-toolkit/compat";
import { z } from "zod";
import { BaseSchema } from "@server/routes/api/schema";
import { MAX_BOT_CHOICES } from "../../shared/GiteaUtils";

const MAX_USERNAME_LENGTH = 40;

export const GiteaCallbackSchema = BaseSchema.extend({
  query: z
    .object({
      code: z.string().nullish(),
      state: z.string(),
      error: z.string().nullish(),
    })
    .refine((req) => !(isEmpty(req.code) && isEmpty(req.error)), {
      message: "one of code or error is required",
    }),
});

export type GiteaCallbackReq = z.infer<typeof GiteaCallbackSchema>;

const InstanceUrl = z.url().startsWith("https://");
const AccountName = z.string().regex(/^[a-z0-9][\w.-]*$/i);
const RepositoryName = z
  .string()
  .regex(/^[a-z0-9][\w.-]*\/(?!\.{1,2}$)[\w.-]+$/i);

export const GiteaInstanceSchema = BaseSchema.extend({
  body: z.object({ url: InstanceUrl }),
});

export type GiteaInstanceReq = z.infer<typeof GiteaInstanceSchema>;

export const GiteaBotAccessSchema = BaseSchema.extend({
  body: z.object({
    url: InstanceUrl,
    /** A token of an administrator, which is used once and never stored. */
    setupToken: z.string().trim().min(1),
  }),
});

export type GiteaBotAccessReq = z.infer<typeof GiteaBotAccessSchema>;

export const GiteaCreateBotSchema = BaseSchema.extend({
  body: GiteaBotAccessSchema.shape.body.extend({
    username: AccountName.max(MAX_USERNAME_LENGTH),
    organizations: z.array(AccountName).max(MAX_BOT_CHOICES),
    repositories: z.array(RepositoryName).max(MAX_BOT_CHOICES),
  }),
});

export type GiteaCreateBotReq = z.infer<typeof GiteaCreateBotSchema>;

export const GiteaConnectTokenSchema = BaseSchema.extend({
  body: z.object({
    url: InstanceUrl,
    accessToken: z.string().trim().min(1),
  }),
});

export type GiteaConnectTokenReq = z.infer<typeof GiteaConnectTokenSchema>;

export const GiteaConnectSchema = BaseSchema.extend({
  body: z.object({
    url: InstanceUrl,
    clientId: z.string().trim().min(1),
    clientSecret: z.string().trim().min(1),
  }),
});

export type GiteaConnectReq = z.infer<typeof GiteaConnectSchema>;

export const GiteaFileSchema = BaseSchema.extend({
  body: z.object({
    url: z.url(),
  }),
});

export type GiteaFileReq = z.infer<typeof GiteaFileSchema>;
