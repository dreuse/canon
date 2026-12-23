import { randomBytes } from "node:crypto";
import z from "zod";
import { getLanguageForFilename } from "@shared/editor/lib/code";
import {
  type IntegrationType,
  IntegrationService,
  UnfurlResourceType,
} from "@shared/types";
import { toError, errToString } from "@shared/utils/error";
import { Second } from "@shared/utils/time";
import { NotFoundError, ValidationError } from "@server/errors";
import Logger from "@server/logging/Logger";
import type { User } from "@server/models";
import { Integration, IntegrationAuthentication } from "@server/models";
import type {
  UnfurlIssueOrPR,
  UnfurlSignature,
  UnfurlURL,
} from "@server/types";
import fetch from "@server/utils/fetch";
import {
  type CodePermalink,
  COMMIT_RESOURCE,
  type FileLocation,
  type GiteaResource,
  GiteaUtils,
  TOKEN_PAGE_PATH,
} from "../shared/GiteaUtils";

const AccessTokenResponseSchema = z.object({
  access_token: z.string(),
  token_type: z.string(),
  expires_in: z.number(),
  refresh_token: z.string(),
});

const UserSchema = z.object({
  id: z.number(),
  login: z.string(),
  full_name: z.string().nullish(),
  avatar_url: z.string(),
  is_admin: z.boolean().nullish(),
});

const InstanceSchema = z.union([
  z.object({ version: z.string() }),
  z.object({ message: z.string() }),
]);

const LabelSchema = z.object({
  name: z.string(),
  color: z.string().optional(),
});

const IssueSchema = z.object({
  number: z.number(),
  title: z.string(),
  body: z.string().nullish(),
  html_url: z.string(),
  state: z.string(),
  user: UserSchema,
  labels: z.array(LabelSchema).nullish(),
  created_at: z.string(),
});

const PullRequestSchema = IssueSchema.extend({
  merged: z.boolean().nullish(),
  draft: z.boolean().nullish(),
});

const RepositorySchema = z.object({
  id: z.number(),
  name: z.string(),
  full_name: z.string(),
  description: z.string().nullish(),
  html_url: z.string(),
  avatar_url: z.string().nullish(),
  private: z.boolean().nullish(),
  owner: UserSchema,
  default_branch: z.string().nullish(),
  open_pr_counter: z.number().nullish(),
});

const CommitSchema = z.object({
  sha: z.string(),
  html_url: z.string(),
  commit: z.object({
    message: z.string(),
    author: z.object({ name: z.string(), date: z.string() }).nullish(),
  }),
  author: UserSchema.nullish(),
});

const BranchSchema = z.object({
  commit: z.object({
    id: z.string(),
    message: z.string(),
    timestamp: z.string(),
  }),
});

const CombinedStatusSchema = z.object({
  state: z.string(),
  sha: z.string(),
  total_count: z.number(),
});

const ReleaseSchema = z.object({
  tag_name: z.string(),
  html_url: z.string(),
  published_at: z.string().nullish(),
});

const TreeSchema = z.object({
  tree: z.array(z.object({ path: z.string(), type: z.string() })),
});

const FileSchema = z.object({
  type: z.literal("file"),
  encoding: z.literal("base64"),
  path: z.string(),
  html_url: z.string().nullish(),
  content: z.string(),
});

const CommentSchema = z.object({ body: z.string().nullish() });

/** The most lines of a file that can be inserted as a code block. */
export const MAX_SNIPPET_LINES = 200;

const FORBIDDEN = 403;
const NOT_FOUND = 404;
const NO_CONTENT = 204;
const MISSING_REPOSITORY_BYTES = 16;
const SIGN_IN_REDIRECTS = [302, 303, 307];
const BASE64_ENCODING = "base64";
const MAX_INSTANCE_RESPONSE_BYTES = 10 * 1024;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_FILE_RESPONSE_BYTES = 1.5 * MAX_FILE_BYTES;
const OVERSIZED_BODY_ERROR = "max-size";
const SHORT_SHA_LENGTH = 7;
const ISO_DATE_LENGTH = 10;
const MARKDOWN_README_REGEX = /^readme\.md$/i;
const README_REGEX = /^readme(\.\w+)?$/i;
const COMMIT_QUERY = "stat=false&files=false&verification=false";

type Repository = z.infer<typeof RepositorySchema>;

type RepositoryStatus = NonNullable<UnfurlURL["statuses"]>[number];

/** An instance, and the token to use it with. */
export interface InstanceParams {
  baseUrl: string;
  accessToken: string;
}

/** A request to the API of an instance. */
export interface GiteaRequest<T extends z.ZodType> extends InstanceParams {
  path: string;
  schema: T;
  body?: Record<string, string | number | boolean | string[]>;
  method?: string;
  headers?: Record<string, string>;
  maxBytes?: number;
}

interface RepositoryParams extends InstanceParams {
  owner: string;
  repo: string;
}

/** A link matched to the connected instance that it belongs to. */
interface Connection<T> {
  baseUrl: string;
  resource: T;
  authentication: IntegrationAuthentication;
}

/** An unsuccessful response from a Gitea instance. */
export class GiteaRequestError extends Error {
  constructor(
    path: string,
    /** The HTTP status of the response. */
    public status: number
  ) {
    super(`Error while requesting ${path} from Gitea; status: ${status}`);
  }
}

export class Gitea {
  /**
   * Checks that a URL is an instance, and what its token page supports.
   *
   * @param baseUrl - the URL to check.
   * @returns whether a link can fill in the page that creates a token.
   * @throws {ValidationError} if the URL is not a Forgejo or Gitea instance.
   */
  public static async hasTokenLinks(baseUrl: string): Promise<boolean> {
    const options = {
      timeout: this.timeout,
      size: MAX_INSTANCE_RESPONSE_BYTES,
    };

    try {
      const [tokenPage] = await Promise.all([
        fetch(`${baseUrl}${TOKEN_PAGE_PATH}`, {
          ...options,
          redirect: "manual",
        }),
        fetch(`${GiteaUtils.getApiUrl(baseUrl)}/version`, options)
          .then((res) => res.json())
          .then((body) => InstanceSchema.parse(body)),
      ]);
      return SIGN_IN_REDIRECTS.includes(tokenPage.status);
    } catch (err) {
      Logger.info("plugins", "Not a Gitea instance", {
        error: errToString(err),
      });
      throw ValidationError(
        "No Forgejo or Gitea instance answered at this address"
      );
    }
  }

  /**
   * Checks that a pasted token can do everything the integration needs.
   *
   * @param params.baseUrl - the URL of the Gitea instance.
   * @param params.accessToken - the token to check.
   * @returns the account that the token belongs to.
   * @throws {ValidationError} if the token cannot be used.
   */
  public static async verifyToken(params: InstanceParams) {
    try {
      const account = await this.getCurrentUser(params);
      if (account.is_admin) {
        throw ValidationError(
          "This account is an administrator, so members could embed any file on the instance. Use an account with less access."
        );
      }

      await this.request({
        ...params,
        path: "/repos/search?limit=1",
        schema: z.object({}),
      });
      await this.verifyCommentScope(params, account.login);
      return account;
    } catch (err) {
      if (!(err instanceof GiteaRequestError)) {
        throw err;
      }
      throw ValidationError(
        err.status === FORBIDDEN
          ? "This token is missing a permission. Create it again with every permission that is listed."
          : "This token doesn’t work. Create a new one and paste it here."
      );
    }
  }

  /**
   * Fetches the user that owns the access token.
   *
   * @param params.baseUrl - the URL of the Gitea instance.
   * @param params.accessToken - the access token for authentication.
   * @returns the user information.
   */
  public static async getCurrentUser(params: {
    baseUrl: string;
    accessToken: string;
  }) {
    const { data } = await this.request({
      ...params,
      path: "/user",
      schema: UserSchema,
    });
    return data;
  }

  /**
   * Fetches the repositories that the user can access.
   *
   * @param params.baseUrl - the URL of the Gitea instance.
   * @param params.accessToken - the access token for authentication.
   * @returns an array of repositories.
   */
  public static async getRepositories(params: {
    baseUrl: string;
    accessToken: string;
  }) {
    const { data } = await this.request({
      ...params,
      path: "/user/repos?limit=50",
      schema: z.array(RepositorySchema),
    });
    return data;
  }

  /**
   * Fetches an issue from a Gitea repository.
   *
   * @param params.baseUrl - the URL of the Gitea instance.
   * @param params.accessToken - the access token for authentication.
   * @param params.owner - the owner of the repository.
   * @param params.repo - the name of the repository.
   * @param params.id - the issue number.
   * @returns the issue data.
   */
  public static async getIssue({
    id,
    ...params
  }: RepositoryParams & { id: number }) {
    const { data } = await this.request({
      ...params,
      path: `${this.repositoryPath(params)}/issues/${id}`,
      schema: IssueSchema,
    });
    return data;
  }

  /**
   * Fetches a pull request from a Gitea repository.
   *
   * @param params.baseUrl - the URL of the Gitea instance.
   * @param params.accessToken - the access token for authentication.
   * @param params.owner - the owner of the repository.
   * @param params.repo - the name of the repository.
   * @param params.id - the pull request number.
   * @returns the pull request data.
   */
  public static async getPullRequest({
    id,
    ...params
  }: RepositoryParams & { id: number }) {
    const { data } = await this.request({
      ...params,
      path: `${this.repositoryPath(params)}/pulls/${id}`,
      schema: PullRequestSchema,
    });
    return data;
  }

  /**
   * Fetches a Gitea repository.
   *
   * @param params.baseUrl - the URL of the Gitea instance.
   * @param params.accessToken - the access token for authentication.
   * @param params.owner - the owner of the repository.
   * @param params.repo - the name of the repository.
   * @returns the repository data.
   */
  public static async getRepository(params: RepositoryParams) {
    const { data } = await this.request({
      ...params,
      path: this.repositoryPath(params),
      schema: RepositorySchema,
    });
    return data;
  }

  /**
   * Fetches the comments on an issue or pull request.
   *
   * @param params.baseUrl - the URL of the Gitea instance.
   * @param params.accessToken - the access token for authentication.
   * @param params.owner - the owner of the repository.
   * @param params.repo - the name of the repository.
   * @param params.id - the issue or pull request number.
   * @returns every comment, as the instance does not paginate them.
   */
  public static async getComments({
    id,
    ...params
  }: RepositoryParams & { id: number }) {
    const { data } = await this.request({
      ...params,
      path: `${this.repositoryPath(params)}/issues/${id}/comments`,
      schema: z.array(CommentSchema),
    });
    return data;
  }

  /**
   * Comments on an issue or pull request.
   *
   * @param params.baseUrl - the URL of the Gitea instance.
   * @param params.accessToken - the access token for authentication.
   * @param params.owner - the owner of the repository.
   * @param params.repo - the name of the repository.
   * @param params.id - the issue or pull request number.
   * @param body - the Markdown of the comment.
   */
  public static async createComment(
    { id, ...params }: RepositoryParams & { id: number },
    body: string
  ) {
    await this.request({
      ...params,
      path: `${this.repositoryPath(params)}/issues/${id}/comments`,
      schema: z.object({}),
      body: { body },
    });
  }

  /**
   * Finds the connected instance that a link belongs to.
   *
   * @param teamId - the team to search.
   * @param parse - parses the link for the URL of an instance.
   * @returns the parsed link and the instance, or undefined when no connected
   * instance recognizes the link.
   */
  public static async findConnection<T>(
    teamId: string,
    parse: (baseUrl: string) => T | undefined
  ): Promise<Connection<T> | undefined> {
    const integrations = (await Integration.findAll({
      where: { service: IntegrationService.Gitea, teamId },
      include: [
        {
          model: IntegrationAuthentication,
          as: "authentication",
          required: true,
        },
      ],
    })) as Integration<IntegrationType.Embed>[];

    for (const { settings, authentication } of integrations) {
      // Integrations without an installation have not completed OAuth yet.
      const baseUrl = settings?.gitea?.installation && settings.gitea.url;
      const resource = baseUrl ? parse(baseUrl) : undefined;
      if (baseUrl && resource) {
        return { baseUrl, resource, authentication };
      }
    }

    return undefined;
  }

  /**
   * Returns the access token of a connection, refreshed if it expires soon.
   *
   * @param baseUrl - the URL of the Gitea instance.
   * @param authentication - the stored credentials.
   * @returns the access token.
   */
  public static async getAccessToken(
    baseUrl: string,
    authentication: IntegrationAuthentication
  ) {
    return authentication.refreshTokenIfNeeded(async (refreshToken: string) =>
      this.refreshToken({
        baseUrl,
        refreshToken,
        clientId: authentication.clientId,
        clientSecret: authentication.clientSecret,
      })
    );
  }

  /**
   * @param url Gitea resource url.
   * @param actor User attempting to unfurl resource url.
   * @returns An object containing resource details e.g, a Gitea pull request.
   */
  public static unfurl: UnfurlSignature = async (url: string, actor: User) => {
    const connection = await this.findConnection(actor.teamId, (baseUrl) =>
      GiteaUtils.parseUrl(url, baseUrl)
    );
    if (!connection) {
      return;
    }

    try {
      return await this.unfurlResource(connection);
    } catch (err) {
      Logger.warn("Failed to fetch resource from Gitea", toError(err));
      return {
        error: errToString(err) || "Unknown error",
      };
    }
  };

  /**
   * Fetches a repository file, or the README when the link has no path.
   *
   * @param teamId - the team whose connected instances are used.
   * @param url - the link to the file or repository.
   * @returns the file path, code language, text and URL.
   * @throws {NotFoundError} when no connected instance can see the file.
   * @throws {ValidationError} when the link is a directory or a large file.
   */
  public static async content(teamId: string, url: URL) {
    const connection = await this.findConnection(teamId, (baseUrl) =>
      GiteaUtils.parseFileUrl(url, baseUrl)
    );
    if (!connection) {
      throw NotFoundError("No connected instance has this file");
    }

    const file = await this.readFile(connection);
    return {
      path: file.path,
      language: getLanguageForFilename(file.path),
      content: file.text,
      url: file.html_url ?? "",
    };
  }

  /**
   * Fetches a line range of a repository file.
   *
   * @param teamId - the team whose connected instances are used.
   * @param url - the link to the lines.
   * @returns the code language and the selected lines.
   * @throws {NotFoundError} when no connected instance can see the file.
   * @throws {ValidationError} when the file is too large, or the lines are too
   * many or outside it.
   */
  public static async snippet(teamId: string, url: URL) {
    const connection = await this.findConnection<CodePermalink>(
      teamId,
      (baseUrl) => GiteaUtils.parseCodePermalink(url, baseUrl)
    );
    if (!connection) {
      throw NotFoundError("No connected instance has these lines");
    }

    const { path, startLine, endLine } = connection.resource;
    if (endLine - startLine >= MAX_SNIPPET_LINES) {
      throw ValidationError(
        `Select at most ${MAX_SNIPPET_LINES} lines to insert as code`
      );
    }

    const { text } = await this.readFile(connection);
    const lines = text.split(/\r?\n/);
    if (startLine > lines.length) {
      throw ValidationError("Line range is outside the file");
    }

    return {
      language: getLanguageForFilename(path),
      code: lines.slice(startLine - 1, endLine).join("\n"),
    };
  }

  /**
   * Exchanges an authorization code for an access token.
   *
   * @param params.code - the authorization code from the OAuth callback.
   * @param params.baseUrl - the URL of the Gitea instance.
   * @param params.clientId - the OAuth client ID of the Gitea application.
   * @param params.clientSecret - the OAuth client secret of the Gitea application.
   * @returns the parsed access token response.
   */
  public static async oauthAccess({
    code,
    baseUrl,
    clientId,
    clientSecret,
  }: {
    code: string;
    baseUrl: string;
    clientId: string;
    clientSecret: string;
  }) {
    return this.requestToken(baseUrl, {
      code,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      redirect_uri: GiteaUtils.callbackUrl(),
    });
  }

  /**
   * Exchanges a refresh token for a new access token.
   *
   * @param params.baseUrl - the URL of the Gitea instance.
   * @param params.refreshToken - the refresh token.
   * @param params.clientId - the OAuth client ID of the Gitea application.
   * @param params.clientSecret - the OAuth client secret of the Gitea application.
   * @returns the parsed access token response.
   * @throws if the client credentials are missing or the request fails.
   */
  public static async refreshToken({
    baseUrl,
    refreshToken,
    clientId,
    clientSecret,
  }: {
    baseUrl: string;
    refreshToken: string;
    clientId: string | null;
    clientSecret: string | null;
  }) {
    if (!clientId || !clientSecret) {
      throw new Error("Gitea integration is missing client credentials");
    }

    return this.requestToken(baseUrl, {
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
    });
  }

  /**
   * Makes an authenticated request to the Gitea API.
   *
   * @param params.baseUrl - the URL of the Gitea instance.
   * @param params.accessToken - the access token for authentication.
   * @param params.path - the API path, starting with a slash.
   * @param params.schema - the schema to parse the response body with.
   * @param params.body - the JSON to send, which makes this a POST request
   * unless there is a method.
   * @param params.method - the HTTP method, if any other than the default.
   * @param params.headers - headers to add, which can replace the token.
   * @param params.maxBytes - the response size to stop reading at, if any.
   * @returns the parsed body and the response headers.
   * @throws {GiteaRequestError} if the response status is not successful.
   */
  public static async request<T extends z.ZodType>({
    baseUrl,
    accessToken,
    path,
    schema,
    body,
    method = body ? "POST" : "GET",
    headers,
    maxBytes,
  }: GiteaRequest<T>) {
    const res = await fetch(`${GiteaUtils.getApiUrl(baseUrl)}${path}`, {
      method,
      timeout: this.timeout,
      size: maxBytes,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

    if (!res.ok) {
      throw new GiteaRequestError(path, res.status);
    }

    // Read the body at once, a body left unread while awaiting other requests
    // can be closed early.
    const data = res.status === NO_CONTENT ? undefined : await res.json();
    return { data: schema.parse(data), headers: res.headers };
  }

  /** The time to wait for a response from a Gitea instance. */
  private static timeout = 10 * Second.ms;

  private static async unfurlResource({
    baseUrl,
    resource,
    authentication,
  }: Connection<GiteaResource>) {
    const params = {
      baseUrl,
      accessToken: await this.getAccessToken(baseUrl, authentication),
      owner: resource.owner,
      repo: resource.repo,
    };

    switch (resource.type) {
      case UnfurlResourceType.Issue:
        return this.transformIssue(
          await this.getIssue({ ...params, id: resource.id })
        );
      case UnfurlResourceType.PR:
        return this.transformPullRequest(
          await this.getPullRequest({ ...params, id: resource.id })
        );
      case COMMIT_RESOURCE:
        return this.unfurlCommit(params, resource.sha);
      default:
        return this.unfurlRepository(params);
    }
  }

  private static async unfurlCommit(params: RepositoryParams, sha: string) {
    const { data } = await this.request({
      ...params,
      path: `${this.repositoryPath(params)}/git/commits/${encodeURIComponent(sha)}?${COMMIT_QUERY}`,
      schema: CommitSchema,
    });

    return {
      type: UnfurlResourceType.URL,
      url: data.html_url,
      title: this.firstLine(data.commit.message),
      description: [
        data.sha.slice(0, SHORT_SHA_LENGTH),
        data.author?.login ?? data.commit.author?.name,
        data.commit.author?.date.slice(0, ISO_DATE_LENGTH),
      ]
        .filter(Boolean)
        .join(" · "),
      thumbnailUrl: data.author?.avatar_url ?? "",
      faviconUrl: this.faviconUrl(params.baseUrl),
    } satisfies UnfurlURL;
  }

  private static async unfurlRepository(params: RepositoryParams) {
    const repository = await this.getRepository(params);

    return {
      type: UnfurlResourceType.URL,
      url: repository.html_url,
      title: repository.full_name,
      description: repository.description ?? "",
      thumbnailUrl: repository.avatar_url || repository.owner.avatar_url,
      faviconUrl: this.faviconUrl(params.baseUrl),
      statuses: await this.repositoryStatuses(params, repository),
    } satisfies UnfurlURL;
  }

  private static async repositoryStatuses(
    params: RepositoryParams,
    repository: Repository
  ): Promise<RepositoryStatus[]> {
    const path = this.repositoryPath(params);
    const branch = encodeURIComponent(repository.default_branch ?? "");

    const [checks, release, head] = await Promise.all([
      this.requestOptional({
        ...params,
        path: `${path}/commits/${branch}/status`,
        schema: CombinedStatusSchema,
      }),
      this.requestOptional({
        ...params,
        path: `${path}/releases/latest`,
        schema: ReleaseSchema,
      }),
      this.requestOptional({
        ...params,
        path: `${path}/branches/${branch}`,
        schema: BranchSchema,
      }),
    ]);

    return [
      ...(checks?.total_count
        ? [
            {
              label: "Checks",
              value: checks.state,
              color: GiteaUtils.getColorForStatus(checks.state),
              url: `${repository.html_url}/commit/${checks.sha}`,
            },
          ]
        : []),
      ...(release
        ? [
            {
              label: "Release",
              value: release.tag_name,
              url: release.html_url,
              timestamp: release.published_at ?? undefined,
            },
          ]
        : []),
      {
        label: "Open pull requests",
        value: String(repository.open_pr_counter ?? 0),
        url: `${repository.html_url}/pulls`,
      },
      ...(head
        ? [
            {
              label: "Last commit",
              value: this.firstLine(head.commit.message),
              url: `${repository.html_url}/commit/${head.commit.id}`,
              timestamp: head.commit.timestamp,
            },
          ]
        : []),
    ];
  }

  private static async readFile({
    baseUrl,
    resource,
    authentication,
  }: Connection<FileLocation>) {
    const params = {
      baseUrl,
      accessToken: await this.getAccessToken(baseUrl, authentication),
      owner: resource.owner,
      repo: resource.repo,
    };

    try {
      const path = resource.path ?? (await this.findReadme(params));
      const query = resource.ref
        ? `?ref=${encodeURIComponent(resource.ref)}`
        : "";
      const { data } = await this.request({
        ...params,
        path: `${this.repositoryPath(params)}/contents/${path
          .split("/")
          .map(encodeURIComponent)
          .join("/")}${query}`,
        schema: z.unknown(),
        maxBytes: MAX_FILE_RESPONSE_BYTES,
      });
      const file = FileSchema.safeParse(data);
      if (!file.success) {
        throw ValidationError("This link is not a file that can be shown");
      }

      return {
        ...file.data,
        text: Buffer.from(file.data.content, BASE64_ENCODING).toString("utf8"),
      };
    } catch (err) {
      if (err instanceof GiteaRequestError && err.status === NOT_FOUND) {
        throw NotFoundError("File not found");
      }
      if (
        err instanceof Error &&
        "type" in err &&
        err.type === OVERSIZED_BODY_ERROR
      ) {
        throw ValidationError("File is too large to show");
      }
      throw err;
    }
  }

  private static async findReadme(params: RepositoryParams) {
    const { default_branch: branch } = await this.getRepository(params);
    const { data } = await this.request({
      ...params,
      path: `${this.repositoryPath(params)}/git/trees/${encodeURIComponent(branch ?? "")}`,
      schema: TreeSchema,
    });
    const names = data.tree
      .filter((entry) => entry.type === "blob")
      .map((entry) => entry.path);
    const readme =
      names.find((name) => MARKDOWN_README_REGEX.test(name)) ??
      names.find((name) => README_REGEX.test(name));
    if (!readme) {
      throw NotFoundError("Repository has no README");
    }
    return readme;
  }

  private static firstLine(message: string) {
    return message.split("\n")[0];
  }

  private static faviconUrl(baseUrl: string) {
    return `${baseUrl}/assets/img/favicon.svg`;
  }

  /**
   * Requests a detail that a repository may not have, such as a release or a
   * commit, so that a card can be shown without it.
   *
   * @param params - the request to make.
   * @returns the parsed body, or undefined when the request fails.
   */
  private static async requestOptional<T extends z.ZodType>(
    params: InstanceParams & { path: string; schema: T }
  ) {
    try {
      return (await this.request(params)).data;
    } catch {
      return undefined;
    }
  }

  /**
   * Checks for the scope to comment by commenting on a repository that does not
   * exist. The instance checks scopes first, so only a missing scope is refused.
   *
   * @param params - the instance and the token.
   * @param login - the account that the token belongs to.
   * @throws {GiteaRequestError} if the scope is missing.
   */
  private static async verifyCommentScope(
    params: InstanceParams,
    login: string
  ) {
    try {
      await this.createComment(
        {
          ...params,
          owner: login,
          repo: randomBytes(MISSING_REPOSITORY_BYTES).toString("hex"),
          id: 1,
        },
        ""
      );
    } catch (err) {
      if (!(err instanceof GiteaRequestError) || err.status !== NOT_FOUND) {
        throw err;
      }
    }
  }

  private static repositoryPath({ owner, repo }: RepositoryParams) {
    return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  }

  private static async requestToken(
    baseUrl: string,
    body: Record<string, string>
  ) {
    const res = await fetch(`${GiteaUtils.getOauthUrl(baseUrl)}/access_token`, {
      method: "POST",
      timeout: this.timeout,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
    });

    if (res.status !== 200) {
      throw new Error(
        `Error while requesting access token from Gitea; status: ${res.status}`
      );
    }

    return AccessTokenResponseSchema.parse(await res.json());
  }

  private static mapLabels(labels: z.infer<typeof IssueSchema>["labels"]) {
    return (labels ?? []).map((label) => ({
      name: label.name,
      color: GiteaUtils.normalizeColor(label.color),
    }));
  }

  private static transformIssue(issue: z.infer<typeof IssueSchema>) {
    return {
      type: UnfurlResourceType.Issue,
      url: issue.html_url,
      id: `#${issue.number}`,
      title: issue.title,
      description: issue.body || null,
      author: {
        name: issue.user.login,
        avatarUrl: issue.user.avatar_url,
      },
      labels: this.mapLabels(issue.labels),
      state: {
        name: issue.state,
        color: GiteaUtils.getColorForStatus(issue.state),
      },
      createdAt: issue.created_at,
    } satisfies UnfurlIssueOrPR;
  }

  private static transformPullRequest(pr: z.infer<typeof PullRequestSchema>) {
    const state = pr.merged ? "merged" : pr.state;
    const draft = !!pr.draft;

    return {
      type: UnfurlResourceType.PR,
      url: pr.html_url,
      id: `#${pr.number}`,
      title: pr.title,
      description: pr.body ?? "",
      author: {
        name: pr.user.login,
        avatarUrl: pr.user.avatar_url,
      },
      state: {
        name: state,
        color: GiteaUtils.getColorForStatus(state, draft),
        draft,
      },
      labels: this.mapLabels(pr.labels),
      createdAt: pr.created_at,
    } satisfies UnfurlIssueOrPR;
  }
}
