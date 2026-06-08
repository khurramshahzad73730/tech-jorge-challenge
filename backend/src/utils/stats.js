/**
 * Utility functions for stats computation.
 * Used by src/routes/stats.js to keep route logic thin.
 */

/**
 * Computes the arithmetic mean of a numeric array.
 * Returns 0 for an empty array to avoid NaN propagation.
 * @param {number[]} arr
 * @returns {number}
 */
function mean(arr) {
  if (arr.length === 0) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

module.exports = { mean };
