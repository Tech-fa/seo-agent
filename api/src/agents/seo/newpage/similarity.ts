import { SHINGLE_SIZE } from './types';
import { countWords } from './tokens';

function normalizeForShingles(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function wordShingles(text: string, size = SHINGLE_SIZE): Set<string> {
  const normalized = normalizeForShingles(text);
  const words = normalized.split(' ').filter(Boolean);
  const shingles = new Set<string>();
  if (words.length < size) {
    if (words.length > 0) {
      shingles.add(words.join(' '));
    }
    return shingles;
  }
  for (let i = 0; i <= words.length - size; i += 1) {
    shingles.add(words.slice(i, i + size).join(' '));
  }
  return shingles;
}

/** Shingled Jaccard similarity (D1: 5-word shingles). */
export function shingledJaccardSimilarity(a: string, b: string): number {
  const left = wordShingles(a);
  const right = wordShingles(b);
  if (left.size === 0 && right.size === 0) {
    return 1;
  }
  if (left.size === 0 || right.size === 0) {
    return 0;
  }
  let intersection = 0;
  for (const shingle of left) {
    if (right.has(shingle)) {
      intersection += 1;
    }
  }
  const union = left.size + right.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function maxSimilarityToExisting(
  bodyText: string,
  existingBodies: string[],
): number {
  let max = 0;
  for (const other of existingBodies) {
    if (countWords(other) < 20) {
      continue;
    }
    const score = shingledJaccardSimilarity(bodyText, other);
    if (score > max) {
      max = score;
    }
  }
  return max;
}