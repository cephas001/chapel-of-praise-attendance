// frontend/utils/matric.js

// Matric numbers accepted by the app: one of the known prefixes followed by
// digits, with nothing else (no spaces, slashes or trailing characters).
//
// Lengths vary in the existing data (FT000153 through FT1000055179 and
// JUPEB260870059), so this deliberately does not pin a digit count. Anchoring
// with ^...$ is what makes it strict.
export const MATRIC_PATTERN = /^(?:FT|JUPEB|DE)\d+$/;

export const MATRIC_EXAMPLE = "FT220202006";
export const MATRIC_FORMAT_HINT =
  "Use FT, JUPEB or DE followed by digits (e.g. FT220202006).";

export const normalizeMatric = (value) =>
  String(value ?? "").trim().toUpperCase();

export const isValidMatric = (value) =>
  MATRIC_PATTERN.test(normalizeMatric(value));
