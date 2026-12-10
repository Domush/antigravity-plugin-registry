/**
 * Compute a bounded 0-100 weighted ranking score for a plugin entry so default
 * catalog ordering balances popularity, recent activity, npm adoption,
 * security posture, and UI completeness.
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
  const recencyScore = 30 * Math.exp(-daysSinceUpdate / 60);

  let npmScore = 0;
  if (plugin.npm && typeof plugin.npm.pkg === "string" && plugin.npm.pkg.trim()) {
    const downloads = Math.max(0, Number(plugin.npm.weeklyDownloads) || 0);
    npmScore = 4 + Math.min(14, (Math.log10(downloads + 1) / 5) * 14);
  }

  const tier = plugin.security?.riskTier;
  const riskWeights = {
    low: 12,
    elevated: 4,
    high: -10,
    unverified: -15,
  };
  const riskScore = riskWeights[tier] ?? -15;

  const sidebarBonus = plugin.surface?.hasSidebarUi ? 4 : 0;
  const iconPresent = hasIcon ?? Boolean(plugin.iconUrl);
  const iconBonus = iconPresent ? 2 : 0;

  const ref = plugin.release?.ref;
  const tagged =
    isTaggedRelease ?? (typeof ref === "string" && ref.trim().length > 0 && !/^(main|master)$/i.test(ref));
  const releaseBonus = tagged ? 2 : 0;

  const total = starsScore + recencyScore + npmScore + riskScore + sidebarBonus + iconBonus + releaseBonus;
  const clamped = Math.max(0, Math.min(100, total));
  return Math.round(clamped * 100) / 100;
}
