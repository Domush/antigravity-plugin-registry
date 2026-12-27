/**
 * Official sidebar client plugin for the Antigravity Community Plugin Registry.
 * Always highlighted and pinned first in the default "Recommended" sort.
 */
export const OFFICIAL_PLUGIN_ID = "Domush/antigravity-community-marketplace";
export const OFFICIAL_OWNER = "Domush";

/**
 * Return true when a plugin entry matches the registry's official client plugin.
 */
export function isOfficialPlugin(plugin) {
  return (
    typeof plugin?.id === "string" &&
    plugin.id.toLowerCase() === OFFICIAL_PLUGIN_ID.toLowerCase()
  );
}

/**
 * Return true when a plugin belongs to the official @EverythingAntigravity maintainer.
 */
export function isEverythingAntigravityPlugin(plugin) {
  const idOwner = typeof plugin?.id === "string" ? plugin.id.split("/")[0] : "";
  const authorLogin = typeof plugin?.author?.login === "string" ? plugin.author.login.trim() : "";
  const target = OFFICIAL_OWNER.toLowerCase();
  return idOwner.toLowerCase() === target || authorLogin.toLowerCase() === target;
}

/**
 * Compute a bounded 0-100 weighted ranking score for a plugin entry so default
 * catalog ordering balances popularity, smooth recency, npm adoption,
 * security posture (tier, finding severity counts, and risky capabilities),
 * and UI completeness.
 */
export function computeDefaultScore(
  plugin,
  { nowMs = Date.now(), hasIcon = null, isTaggedRelease = null } = {}
) {
  if (!plugin || typeof plugin !== "object") {
    return 0;
  }

  const stars = Math.max(0, Number(plugin.stats?.stars) || 0);
  const starsScore = Math.min(32, (Math.log10(stars + 1) / Math.log10(5001)) * 32);

  const updatedRaw = plugin.stats?.pushedAt || plugin.release?.publishedAt || "";
  const updatedMs = Date.parse(updatedRaw);
  const daysSinceUpdate = Number.isNaN(updatedMs)
    ? 365
    : Math.max(0, (nowMs - updatedMs) / 86_400_000);
  const recencyScore = 22 * Math.exp(-daysSinceUpdate / 120);

  let npmScore = 0;
  if (plugin.npm && typeof plugin.npm.pkg === "string" && plugin.npm.pkg.trim()) {
    const downloads = Math.max(0, Number(plugin.npm.weeklyDownloads) || 0);
    npmScore = 4 + Math.min(14, (Math.log10(downloads + 1) / 5) * 14);
  }

  const tier = plugin.security?.riskTier;
  const riskWeights = {
    low: 16,
    elevated: 8,
    high: -4,
    unverified: -20,
  };
  const riskScore = riskWeights[tier] ?? -20;

  const fc = plugin.security?.findingCounts;
  let findingPenalty = 0;
  if (fc && typeof fc === "object") {
    const critCount = Math.max(0, Number(fc.critical) || 0);
    const highCount = Math.max(0, Number(fc.high) || 0);
    const medCount = Math.max(0, Number(fc.medium) || 0);
    const lowCount = Math.max(0, Number(fc.low) || 0);
    findingPenalty += Math.min(30, critCount * 12);
    findingPenalty += Math.min(16, highCount * 1.5);
    findingPenalty += Math.min(6, medCount * 0.15);
    findingPenalty += Math.min(2, lowCount * 0.05);
  }

  // Only penalize opaque, tracking, injection, unpinned, credential, or dynamic-exec
  // capabilities here to avoid triple-counting standard shell hooks already reflected
  // in riskTier and findingCounts.
  const caps = new Set(Array.isArray(plugin.security?.capabilities) ? plugin.security.capabilities : []);
  let capPenalty = 0;
  if (caps.has("telemetry_tracking")) capPenalty += 15;
  if (caps.has("contains_minified")) capPenalty += 12;
  if (caps.has("prompt_injection_suspect")) capPenalty += 15;
  if (caps.has("unpinned_remote_runtime")) capPenalty += 8;
  if (caps.has("credential_access")) capPenalty += 6;
  if (caps.has("dynamic_code_exec")) capPenalty += 6;

  const officialBonus = isEverythingAntigravityPlugin(plugin) ? 12 : 0;
  const sidebarBonus = plugin.surface?.hasSidebarUi ? 4 : 0;
  const iconPresent = hasIcon ?? Boolean(plugin.iconUrl);
  const iconBonus = iconPresent ? 2 : 0;

  const ref = plugin.release?.ref;
  const tagged =
    isTaggedRelease ?? (typeof ref === "string" && ref.trim().length > 0 && !/^(main|master)$/i.test(ref));
  const releaseBonus = tagged ? 2 : 0;

  const total =
    starsScore +
    recencyScore +
    npmScore +
    riskScore -
    findingPenalty -
    capPenalty +
    officialBonus +
    sidebarBonus +
    iconBonus +
    releaseBonus;
  const clamped = Math.max(0, Math.min(100, total));
  return Math.round(clamped * 100) / 100;
}

/**
 * Sort plugins in-place using the default "Recommended" order:
 * official registry client first, then descending live weighted score,
 * stars, and name.
 */
export function sortPluginsRecommended(plugins, { nowMs = Date.now() } = {}) {
  const scoreMap = new Map();
  for (const p of plugins) {
    scoreMap.set(p, computeDefaultScore(p, { nowMs }));
  }
  return plugins.sort((a, b) => {
    const officialDiff = Number(isOfficialPlugin(b)) - Number(isOfficialPlugin(a));
    if (officialDiff !== 0) return officialDiff;
    const scoreDiff = (scoreMap.get(b) ?? 0) - (scoreMap.get(a) ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    const starDiff = (b?.stats?.stars || 0) - (a?.stats?.stars || 0);
    if (starDiff !== 0) return starDiff;
    return String(a?.name || "").localeCompare(String(b?.name || ""));
  });
}
