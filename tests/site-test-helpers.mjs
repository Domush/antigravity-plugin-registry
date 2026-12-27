function makePlugin(overrides = {}) {
  return {
    id: "acme/sample-plugin",
    name: "Sample Plugin",
    version: "1.2.3",
    license: "MIT",
    repoUrl: "https://github.com/acme/sample-plugin",
    iconUrl: "https://cdn.example.com/icon.png",
    summary: "Short deterministic summary.",
    author: {
      login: "acme-dev",
      avatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
    },
    stats: {
      stars: 42,
      pushedAt: "2026-01-15T12:00:00Z",
    },
    surface: {
      hasSidebarUi: false,
    },
    requiresCredentials: false,
    security: {
      riskTier: "low",
      capabilities: ["prompt_rules_only"],
    },
    release: {
      sha: "abcdef1234567890abcdef1234567890abcdef12",
      ref: "v1.2.3",
      contentTreeSha256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      tarballUrl: "https://api.github.com/repos/acme/sample-plugin/tarball/v1.2.3",
      archiveBytes: 20480,
    },
    ...overrides,
  };
}
export { makePlugin };
