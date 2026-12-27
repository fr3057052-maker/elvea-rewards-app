function generateReferralCode(firstName, customerId) {
  const base = (firstName || 'CUST').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 10) || 'CUST';
  return `${base}${String(customerId).slice(-4)}`;
}

function calculatePoints(orderSubtotal, percent) {
  return Math.round(orderSubtotal * (percent / 100));
}

function getTierProgress(points, tiers) {
  const sorted = Object.entries(tiers).sort((a, b) => a[1] - b[1]);
  for (const [name, threshold] of sorted) {
    if (points < threshold) {
      return { nextTier: name, pointsNeeded: threshold - points, threshold };
    }
  }
  return { nextTier: null, pointsNeeded: 0, threshold: null };
}

module.exports = { generateReferralCode, calculatePoints, getTierProgress };
