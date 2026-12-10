const COMMIT_SHA_RE = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/;
const DEFAULT_BATCH_SIZE = 40;

/**
 * Build a parameterized GraphQL query resolving latestRelease and defaultBranchRef
 * commit OIDs for a chunk of up to `DEFAULT_BATCH_SIZE` repositories.
 */
export function buildBatchReleaseQuery(repos) {
  const varDecls = [];
  const fields = [];
  const variables = {};

  repos.forEach((repo, idx) => {
    const [owner, name] = String(repo.full_name || "").split("/");
    if (!owner || !name) return;
    varDecls.push(`$o${idx}: String!, $n${idx}: String!`);
    variables[`o${idx}`] = owner;
    variables[`n${idx}`] = name;
    fields.push(
      `r${idx}: repository(owner: $o${idx}, name: $n${idx}) {` +
        ` latestRelease { tagName isDraft isPrerelease publishedAt description tagCommit { oid committedDate } }` +
        ` defaultBranchRef { name target { ... on Commit { oid committedDate } } }` +
        ` }`
    );
  });

  if (fields.length === 0) return null;
  const query = `query(${varDecls.join(", ")}) {\n  ${fields.join("\n  ")}\n}`;
  return { query, variables };
}

/**
 * Extract `{ ref, sha, publishedAt, releaseNotes }` from a GraphQL repository node,
 * matching `resolveTargetRelease` release-first semantics.
 */
export function extractTargetFromGraphQLNode(node, repo) {
  if (!node || typeof node !== "object") return null;

  const rel = node.latestRelease;
  if (rel && !rel.isDraft && !rel.isPrerelease) {
    const tagSha = rel.tagCommit?.oid;
    if (typeof rel.tagName === "string" && rel.tagName && COMMIT_SHA_RE.test(tagSha || "")) {
      return {
        ref: rel.tagName,
        sha: tagSha,
        publishedAt: rel.publishedAt || rel.tagCommit?.committedDate || repo.pushed_at,
        releaseNotes: (rel.description || "").slice(0, 8192),
      };
    }
    // Annotated tag without tagCommit oid or unexpected shape -> let REST resolveTargetRelease handle it
    return null;
  }

  const branchTarget = node.defaultBranchRef?.target;
  if (branchTarget?.oid && COMMIT_SHA_RE.test(branchTarget.oid)) {
    return {
      ref: node.defaultBranchRef.name || repo.default_branch || "main",
      sha: branchTarget.oid,
      publishedAt: branchTarget.committedDate || repo.pushed_at,
      releaseNotes: "",
    };
  }

  return null;
}

/**
 * Resolve target releases/commits for many repositories in batched GraphQL queries.
 * Returns a Map keyed by `repo.full_name.toLowerCase()`; any unresolved repository
 * is omitted so callers can fall back to REST `resolveTargetRelease`.
 */
export async function resolveBatchTargetsViaGraphQL({
  repos,
  githubFetch,
  apiBase = "https://api.github.com",
  batchSize = DEFAULT_BATCH_SIZE,
}) {
  const resolved = new Map();
  if (!Array.isArray(repos) || repos.length === 0) return resolved;

  const size = Math.max(1, Math.min(50, Number(batchSize) || DEFAULT_BATCH_SIZE));
  for (let start = 0; start < repos.length; start += size) {
    const chunk = repos.slice(start, start + size);
    const payload = buildBatchReleaseQuery(chunk);
    if (!payload) continue;

    try {
      const res = await githubFetch(`${apiBase}/graphql`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        console.warn(`[graphql] Batch query returned HTTP ${res.status}; falling back to REST for remaining repos`);
        continue;
      }
      const json = await res.json();
      const data = json?.data;
      if (!data || typeof data !== "object") continue;

      chunk.forEach((repo, idx) => {
        const node = data[`r${idx}`];
        const target = extractTargetFromGraphQLNode(node, repo);
        if (target) {
          resolved.set(repo.full_name.toLowerCase(), target);
        }
      });
    } catch (err) {
      console.warn(`[graphql] Batch release query failed (${err.message}); falling back to REST`);
    }
  }

  return resolved;
}
