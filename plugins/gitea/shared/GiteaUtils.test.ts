import { MentionType, UnfurlResourceType } from "@shared/types";
import { COMMIT_RESOURCE, GiteaUtils, REPO_RESOURCE } from "./GiteaUtils";

const baseUrl = "https://gitea.example.com";

describe("GiteaUtils.parseUrl", () => {
  it("should parse an issue url", () => {
    const url = `${baseUrl}/owner/repo/issues/12`;
    expect(GiteaUtils.parseUrl(url, baseUrl)).toEqual({
      owner: "owner",
      repo: "repo",
      type: UnfurlResourceType.Issue,
      id: 12,
      url,
    });
  });

  it("should parse a pull request url", () => {
    const url = `${baseUrl}/owner/repo/pulls/3/files`;
    expect(GiteaUtils.parseUrl(url, baseUrl)).toEqual({
      owner: "owner",
      repo: "repo",
      type: UnfurlResourceType.PR,
      id: 3,
      url,
    });
  });

  it("should parse a repository url", () => {
    const url = `${baseUrl}/owner/repo/`;
    expect(GiteaUtils.parseUrl(url, baseUrl)).toEqual({
      owner: "owner",
      repo: "repo",
      type: REPO_RESOURCE,
      url,
    });
  });

  it("should parse a commit url", () => {
    const url = `${baseUrl}/owner/repo/commit/abc123`;
    expect(GiteaUtils.parseUrl(url, baseUrl)).toEqual({
      owner: "owner",
      repo: "repo",
      type: COMMIT_RESOURCE,
      sha: "abc123",
      url,
    });
    expect(
      GiteaUtils.parseUrl(`${baseUrl}/owner/repo/commit`, baseUrl)
    ).toBeUndefined();
  });

  it("should parse urls on an instance served from a sub-path", () => {
    const base = "https://example.com/gitea/";
    expect(
      GiteaUtils.parseUrl("https://example.com/gitea/owner/repo/issues/1", base)
    ).toMatchObject({ owner: "owner", repo: "repo", id: 1 });
    expect(
      GiteaUtils.parseUrl("https://example.com/owner/repo/issues/1", base)
    ).toBeUndefined();
  });

  it("should return undefined for another host", () => {
    expect(
      GiteaUtils.parseUrl("https://github.com/owner/repo/issues/1", baseUrl)
    ).toBeUndefined();
  });

  it("should return undefined for unsupported paths", () => {
    expect(
      GiteaUtils.parseUrl(`${baseUrl}/owner/repo/src/branch/main`, baseUrl)
    ).toBeUndefined();
    expect(
      GiteaUtils.parseUrl(`${baseUrl}/owner/repo/issues/new`, baseUrl)
    ).toBeUndefined();
    expect(
      GiteaUtils.parseUrl(`${baseUrl}/explore/repos`, baseUrl)
    ).toBeUndefined();
    expect(GiteaUtils.parseUrl(`${baseUrl}/owner`, baseUrl)).toBeUndefined();
    expect(GiteaUtils.parseUrl("not a url", baseUrl)).toBeUndefined();
  });
});

describe("GiteaUtils.mentionType", () => {
  it("should return the mention type for supported urls", () => {
    expect(
      GiteaUtils.mentionType(new URL(`${baseUrl}/o/r/issues/1`), baseUrl)
    ).toEqual(MentionType.Issue);
    expect(
      GiteaUtils.mentionType(new URL(`${baseUrl}/o/r/pulls/1`), baseUrl)
    ).toEqual(MentionType.PullRequest);
    expect(GiteaUtils.mentionType(new URL(`${baseUrl}/o/r`), baseUrl)).toEqual(
      MentionType.URL
    );
    expect(
      GiteaUtils.mentionType(new URL(`${baseUrl}/o/r/commit/abc`), baseUrl)
    ).toEqual(MentionType.URL);
  });

  it("should not mention files", () => {
    expect(
      GiteaUtils.mentionType(
        new URL(`${baseUrl}/o/r/src/branch/main/a.ts`),
        baseUrl
      )
    ).toBeUndefined();
  });
});

describe("GiteaUtils.parseFileUrl", () => {
  const parse = (path: string, base = baseUrl) =>
    GiteaUtils.parseFileUrl(new URL(`${base}${path}`), base);

  it("should parse a file on a branch, tag or commit", () => {
    for (const refType of ["branch", "tag", "commit"]) {
      expect(
        parse(`/acme/app/src/${refType}/v1/docs/my%20guide.md#L3`)
      ).toEqual({
        owner: "acme",
        repo: "app",
        ref: "v1",
        path: "docs/my guide.md",
      });
    }
  });

  it("should parse a repository root as its README", () => {
    for (const path of ["/acme/app", "/acme/app/", "/acme/app#readme"]) {
      expect(parse(path)).toEqual({ owner: "acme", repo: "app" });
    }
  });

  it("should parse a file on an instance served from a sub-path", () => {
    expect(
      parse("/acme/app/src/branch/main/a.ts", "https://example.com/git")
    ).toEqual({ owner: "acme", repo: "app", ref: "main", path: "a.ts" });
  });

  it("should reject other links", () => {
    for (const path of [
      "/acme",
      "/explore/repos",
      "/acme/app/issues/1",
      "/acme/app/src/branch/main",
      "/acme/app/src/main/a.ts",
      "/acme/app/src/branch/main/%zz.md",
    ]) {
      expect(parse(path)).toBeUndefined();
    }
    expect(
      GiteaUtils.parseFileUrl(new URL("https://github.com/acme/app"), baseUrl)
    ).toBeUndefined();
  });

  it("should reject a path that climbs out of the repository", () => {
    for (const path of [
      "/acme/app/src/branch/main/..%2F..%2F..%2Fuser",
      "/acme/app/src/branch/main/docs%2F..%2F..%2Fsecret",
      "/acme/app/src/branch/main/.%2Fa.ts",
    ]) {
      expect(parse(path)).toBeUndefined();
    }
  });
});

describe("GiteaUtils.parseCodePermalink", () => {
  const parse = (path: string) =>
    GiteaUtils.parseCodePermalink(new URL(`${baseUrl}${path}`), baseUrl);

  it("should parse a line range in a file", () => {
    expect(parse("/acme/app/src/commit/abc/src/a.ts#L2-L4")).toEqual({
      owner: "acme",
      repo: "app",
      ref: "abc",
      path: "src/a.ts",
      startLine: 2,
      endLine: 4,
    });
  });

  it("should reject links without a file or a line range", () => {
    for (const path of [
      "/acme/app/src/commit/abc/src/a.ts",
      "/acme/app/src/commit/abc/src/a.ts#L4-L2",
      "/acme/app#L1",
      "/acme/app/issues/1#L1",
    ]) {
      expect(parse(path)).toBeUndefined();
    }
  });
});

describe("GiteaUtils.normalizeColor", () => {
  it("should add a leading hash", () => {
    expect(GiteaUtils.normalizeColor("e11d21")).toEqual("#e11d21");
    expect(GiteaUtils.normalizeColor("#e11d21")).toEqual("#e11d21");
    expect(GiteaUtils.normalizeColor(undefined)).toEqual(
      GiteaUtils.defaultLabelColor
    );
  });
});

describe("GiteaUtils.tokenPageUrl", () => {
  const options = { name: "Canon setup", scopes: ["write:admin", "read:user"] };

  it("should fill in the token when the instance supports it", () => {
    const url = new URL(
      GiteaUtils.tokenPageUrl("https://git.test/forge", {
        ...options,
        hasTokenLinks: true,
      })
    );
    expect(url.pathname).toBe("/forge/user/settings/applications/tokens/new");
    expect(url.searchParams.get("name")).toBe("Canon setup");
    expect(url.searchParams.getAll("scope")).toEqual(options.scopes);
    expect(url.searchParams.get("resource")).toBe("all");
  });

  it("should open the list of applications on other instances", () => {
    expect(
      GiteaUtils.tokenPageUrl("https://git.test", {
        ...options,
        hasTokenLinks: false,
      })
    ).toBe("https://git.test/user/settings/applications");
  });
});

describe("GiteaUtils.normalizeInstanceUrl", () => {
  it("should accept an address the way people type it", () => {
    expect(GiteaUtils.normalizeInstanceUrl(" git.test/ ")).toBe(
      "https://git.test"
    );
    expect(GiteaUtils.normalizeInstanceUrl("https://git.test/forge/")).toBe(
      "https://git.test/forge"
    );
    expect(GiteaUtils.normalizeInstanceUrl("http://git.test")).toBe(
      "http://git.test"
    );
  });
});
