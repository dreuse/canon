import { type LineRange, parseLineRange } from "@shared/editor/lib/code";
import env from "@shared/env";
import { integrationSettingsPath } from "@shared/utils/routeHelpers";
import { MentionType, UnfurlResourceType } from "@shared/types";

export const GiteaOAuthNonceCookie = "giteaOAuthNonce";

export type OAuthState = {
  teamId: string;
  nonce: string;
};

/** The type of a commit parsed from a URL. */
export const COMMIT_RESOURCE = "commit";

/** The type of a repository parsed from a URL. */
export const REPO_RESOURCE = "repo";

/** The scope that allows comments on issues and pull requests. */
export const COMMENT_SCOPE = "write:issue";

/** The most organizations, and the most repositories, to choose from. */
export const MAX_BOT_CHOICES = 200;

/** The page that creates a token, on instances that have one. */
export const TOKEN_PAGE_PATH = "/user/settings/applications/tokens/new";

/** The page that lists the tokens of an account. */
const APPLICATIONS_PATH = "/user/settings/applications";

/** A file in a repository, or its README when there is no path. */
export interface FileLocation {
  owner: string;
  repo: string;
  ref?: string;
  path?: string;
}

/** A range of lines in a file of a repository. */
export interface CodePermalink extends LineRange {
  owner: string;
  repo: string;
  ref: string;
  path: string;
}

/** A resource parsed from a Gitea URL. */
export type GiteaResource =
  | {
      owner: string;
      repo: string;
      type: UnfurlResourceType.Issue | UnfurlResourceType.PR;
      id: number;
      url: string;
    }
  | {
      owner: string;
      repo: string;
      type: typeof COMMIT_RESOURCE;
      sha: string;
      url: string;
    }
  | {
      owner: string;
      repo: string;
      type: typeof REPO_RESOURCE;
      url: string;
    };

/** The kinds of ref that a link to a file can point at. */
const REF_TYPES = new Set(["branch", "tag", "commit"]);

/** Path segments that would resolve to another API path. */
const UNSAFE_SEGMENTS = new Set(["", ".", ".."]);

export class GiteaUtils {
  /** Fallback color for labels returned without color details. */
  public static defaultLabelColor = "#6B7280";

  /** The OAuth scopes requested from Gitea. */
  public static scopes = [
    "read:user",
    "read:organization",
    "read:repository",
    COMMENT_SCOPE,
  ];

  /** The scopes of the token that a connected account uses. */
  public static tokenScopes = ["read:user", "read:repository", COMMENT_SCOPE];

  /** The scopes of the administrator token that sets up a bot account. */
  public static setupScopes = [
    "write:admin",
    "write:organization",
    "write:repository",
    "read:user",
  ];

  /** Top-level paths that Gitea reserves, which are never an owner. */
  private static systemPaths = new Set([
    "-",
    ".well-known",
    "admin",
    "api",
    "assets",
    "attachments",
    "avatars",
    "explore",
    "issues",
    "login",
    "milestones",
    "notifications",
    "org",
    "pulls",
    "repo",
    "user",
  ]);

  public static get url() {
    return integrationSettingsPath("gitea");
  }

  /**
   * Gets the OAuth URL for a Gitea instance.
   *
   * @param baseUrl - the URL of the Gitea instance.
   * @returns the OAuth URL.
   */
  public static getOauthUrl(baseUrl: string): string {
    return `${baseUrl}/login/oauth`;
  }

  /**
   * Gets the API URL for a Gitea instance.
   *
   * @param baseUrl - the URL of the Gitea instance.
   * @returns the API URL.
   */
  public static getApiUrl(baseUrl: string): string {
    return `${baseUrl}/api/v1`;
  }

  /**
   * Completes the address of an instance the way people type it.
   *
   * @param input - the address, with or without a protocol.
   * @returns the URL without a trailing slash.
   */
  public static normalizeInstanceUrl(input: string): string {
    const address = input.trim().replace(/\/+$/, "");
    return /^https?:\/\//i.test(address) ? address : `https://${address}`;
  }

  /**
   * Gets the page of an instance where a person creates an access token.
   *
   * @param baseUrl - the URL of the Gitea instance.
   * @param options.name - the name to give the token.
   * @param options.scopes - the scopes to select.
   * @param options.hasTokenLinks - whether the instance can fill in the token
   * from a link.
   * @returns the URL of the page.
   */
  public static tokenPageUrl(
    baseUrl: string,
    {
      name,
      scopes,
      hasTokenLinks,
    }: { name: string; scopes: string[]; hasTokenLinks: boolean }
  ): string {
    if (!hasTokenLinks) {
      return `${baseUrl}${APPLICATIONS_PATH}`;
    }

    const params = new URLSearchParams([
      ["name", name],
      ["resource", "all"],
      ...scopes.map((scope) => ["scope", scope]),
    ]);
    return `${baseUrl}${TOKEN_PAGE_PATH}?${params.toString()}`;
  }

  /**
   * Generates the error URL for Gitea authorization errors.
   *
   * @param error - the error message to include in the URL.
   * @returns the URL to redirect to upon authorization error.
   */
  public static errorUrl(error: string): string {
    return `${this.url}?error=${encodeURIComponent(error)}`;
  }

  /**
   * Generates the callback URL for Gitea OAuth.
   *
   * @param baseUrl - the base URL of the application.
   * @param params - optional query parameters to include in the callback URL.
   * @returns the full callback URL.
   */
  public static callbackUrl(
    { baseUrl, params }: { baseUrl: string; params?: string } = {
      baseUrl: env.URL,
      params: undefined,
    }
  ): string {
    const callbackPath = "/api/gitea.callback";
    return params
      ? `${baseUrl}${callbackPath}?${params}`
      : `${baseUrl}${callbackPath}`;
  }

  /**
   * Generates the authorization URL for Gitea OAuth.
   *
   * @param state - the OAuth state with teamId for routing and nonce for CSRF.
   * @param baseUrl - the URL of the Gitea instance.
   * @param clientId - the OAuth client ID of the Gitea application.
   * @returns the full URL to redirect the user to Gitea's authorization page.
   */
  public static authUrl(
    state: OAuthState,
    baseUrl: string,
    clientId: string
  ): string {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: this.callbackUrl(),
      response_type: "code",
      state: JSON.stringify(state),
      scope: this.scopes.join(" "),
    });

    return `${this.getOauthUrl(baseUrl)}/authorize?${params.toString()}`;
  }

  /**
   * Parses an OAuth state string from a Gitea callback.
   *
   * @param state - the state string carried in the callback query.
   * @returns the parsed OAuth state.
   */
  public static parseState(state: string): OAuthState | undefined {
    try {
      return JSON.parse(state);
    } catch {
      return undefined;
    }
  }

  /**
   * Returns the path segments of a URL relative to a Gitea instance.
   *
   * @param url - the URL to split.
   * @param baseUrl - the URL of the Gitea instance, which may include a path.
   * @returns the path segments, or undefined if the URL is not on the instance.
   */
  public static pathParts(url: URL, baseUrl: string): string[] | undefined {
    let base: URL;

    try {
      base = new URL(baseUrl);
    } catch {
      return;
    }

    if (url.host !== base.host) {
      return;
    }

    // Instances can be served from a sub-path, e.g. https://example.com/gitea
    const basePath = base.pathname.replace(/\/+$/, "");
    if (basePath && !url.pathname.startsWith(`${basePath}/`)) {
      return;
    }

    return url.pathname.slice(basePath.length).split("/").filter(Boolean);
  }

  /**
   * Parses a Gitea URL and extracts resource identifiers.
   *
   * @param url - the Gitea URL to parse.
   * @param baseUrl - the URL of the Gitea instance, which may include a path.
   * @returns the resource identifiers, or undefined if the URL is not recognized.
   */
  public static parseUrl(
    url: string,
    baseUrl: string
  ): GiteaResource | undefined {
    let parsed: URL;

    try {
      parsed = new URL(url);
    } catch {
      return;
    }

    const parts = this.pathParts(parsed, baseUrl);
    if (!parts || parts.length < 2 || this.systemPaths.has(parts[0])) {
      return;
    }

    const [owner, repo, segment, resourceId] = parts;

    // Repository URL, e.g. /owner/repo
    if (parts.length === 2) {
      return { owner, repo, type: REPO_RESOURCE, url };
    }

    if (segment === "commit") {
      return resourceId
        ? { owner, repo, type: COMMIT_RESOURCE, sha: resourceId, url }
        : undefined;
    }

    // e.g. /owner/repo/issues/123 or /owner/repo/pulls/123
    const type =
      segment === "issues"
        ? UnfurlResourceType.Issue
        : segment === "pulls"
          ? UnfurlResourceType.PR
          : undefined;
    const id = Number(resourceId);
    if (!type || !Number.isInteger(id) || id <= 0) {
      return;
    }

    return { owner, repo, type, id, url };
  }

  /**
   * Parses a link to an issue or pull request.
   *
   * @param url - the URL to parse.
   * @param baseUrl - the URL of the Gitea instance, which may include a path.
   * @returns the issue or pull request identifiers, or undefined for any other
   * link.
   */
  public static parseIssueOrPR(url: string, baseUrl: string) {
    const resource = this.parseUrl(url, baseUrl);
    return resource && "id" in resource ? resource : undefined;
  }

  /**
   * Parses a link to a file, or to a repository root, which stands for its
   * README.
   *
   * @param url - the URL to parse.
   * @param baseUrl - the URL of the Gitea instance, which may include a path.
   * @returns the file location, without a path for a repository root, or
   * undefined for any other link.
   */
  public static parseFileUrl(
    url: URL,
    baseUrl: string
  ): FileLocation | undefined {
    const parts = this.pathParts(url, baseUrl);
    if (!parts || parts.length < 2 || this.systemPaths.has(parts[0])) {
      return;
    }

    const [owner, repo, view, refType, ref, ...segments] = parts;
    if (parts.length === 2) {
      return { owner, repo };
    }

    if (view !== "src" || !REF_TYPES.has(refType) || !segments.length) {
      return;
    }

    try {
      const path = segments.map(decodeURIComponent).join("/");
      return path.split("/").some((segment) => UNSAFE_SEGMENTS.has(segment))
        ? undefined
        : { owner, repo, ref: decodeURIComponent(ref), path };
    } catch {
      return;
    }
  }

  /**
   * Parses a link to a line range in a file.
   *
   * @param url - the URL to parse.
   * @param baseUrl - the URL of the Gitea instance, which may include a path.
   * @returns the file location and line range, or undefined for any other link.
   */
  public static parseCodePermalink(
    url: URL,
    baseUrl: string
  ): CodePermalink | undefined {
    const file = this.parseFileUrl(url, baseUrl);
    const lines = parseLineRange(url.hash);
    if (!file?.ref || !file.path || !lines) {
      return;
    }

    const { owner, repo, ref, path } = file;
    return { owner, repo, ref, path, ...lines };
  }

  /**
   * Determines the type of mention a Gitea URL represents.
   *
   * @param url - the URL to evaluate.
   * @param baseUrl - the URL of the Gitea instance.
   * @returns the mention type, or undefined if the URL cannot be mentioned.
   */
  public static mentionType(
    url: URL,
    baseUrl: string
  ): MentionType | undefined {
    switch (this.parseUrl(url.toString(), baseUrl)?.type) {
      case UnfurlResourceType.PR:
        return MentionType.PullRequest;
      case UnfurlResourceType.Issue:
        return MentionType.Issue;
      case COMMIT_RESOURCE:
      case REPO_RESOURCE:
        return MentionType.URL;
      default:
        return undefined;
    }
  }

  /**
   * Returns the color associated with a given status.
   *
   * @param status - the status of the resource, or of the checks on a commit.
   * @param isDraft - whether the resource is a draft pull request.
   * @returns the color associated with the status.
   */
  public static getColorForStatus(
    status: string,
    isDraft: boolean = false
  ): string {
    const statusColors: Record<string, string> = {
      open: isDraft ? "#848d97" : "#21ba45",
      closed: "#db2828",
      merged: "#a333c8",
      success: "#21ba45",
      pending: "#f8ae1a",
      warning: "#f8ae1a",
      failure: "#db2828",
      error: "#db2828",
    };
    return statusColors[status] ?? "#848d97";
  }

  /**
   * Normalizes a Gitea label color to a hex color string.
   *
   * @param color - the label color, with or without a leading "#".
   * @returns the hex color string.
   */
  public static normalizeColor(color: string | undefined): string {
    if (!color) {
      return this.defaultLabelColor;
    }
    return color.startsWith("#") ? color : `#${color}`;
  }
}
