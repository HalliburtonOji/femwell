const tiers = { free: 0, plus: 1, pro: 2 };

export function canAccessContent(tier, plan) {
  const required = tier || "free";
  const rank = Object.hasOwn(tiers, plan) ? tiers[plan] : 0;
  return Object.hasOwn(tiers, required) && tiers[required] <= rank;
}
