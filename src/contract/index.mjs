import { locales, messages } from "./lightbox.mjs";

const pluralRules = new Map(Object.keys(locales).map((locale) => [locale, new Intl.PluralRules(locale)]));
const branchOrder = ["zero", "one", "two", "few", "many", "other"];
const variable = /\{([a-z][a-z0-9_]*)\}/g;

// Explicit Unicode bidi controls a translator might type or paste to force a
// parameter's direction. The card renders every placeholder inside its own
// bidi isolation island instead, so these characters must never live in the
// catalog text: they would be copied with the sentence and reordered or
// stripped by every downstream consumer.
export const directionControls = [
  { codePoint: 0x200e, label: "Left-to-right mark (LRM)" },
  { codePoint: 0x200f, label: "Right-to-left mark (RLM)" },
  { codePoint: 0x202a, label: "Left-to-right embedding (LRE)" },
  { codePoint: 0x202b, label: "Right-to-left embedding (RLE)" },
  { codePoint: 0x202c, label: "Pop directional formatting (PDF)" },
  { codePoint: 0x202d, label: "Left-to-right override (LRO)" },
  { codePoint: 0x202e, label: "Right-to-left override (RLO)" },
  { codePoint: 0x2066, label: "Left-to-right isolate (LRI)" },
  { codePoint: 0x2067, label: "Right-to-left isolate (RLI)" },
  { codePoint: 0x2068, label: "First strong isolate (FSI)" },
  { codePoint: 0x2069, label: "Pop directional isolate (PDI)" },
];
const directionControlPattern = /[\u200e-\u200f\u202a-\u202e\u2066-\u2069]/u;
const directionControlByCode = new Map(directionControls.map((item) => [item.codePoint, item]));

export const hasDirectionControl = (text) => directionControlPattern.test(text);

export function findDirectionControls(text) {
  const hits = [];
  for (const [index, character] of [...text].entries()) {
    const meta = directionControlByCode.get(character.codePointAt(0));
    if (meta) {
      hits.push({ index, code: "U+" + meta.codePoint.toString(16).toUpperCase().padStart(4, "0"), ...meta });
    }
  }
  return hits;
}

export const hasLocale = (locale) => Object.hasOwn(locales, locale);
export const hasMessage = (key) => Object.hasOwn(messages, key);
export const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function branchesFor(key, locale) {
  if (!hasMessage(key) || !hasLocale(locale)) throw new RangeError("Unknown message or locale");
  if (!messages[key].plural) return ["text"];
  const categories = pluralRules.get(locale).resolvedOptions().pluralCategories;
  return branchOrder.filter((branch) => categories.includes(branch));
}

export function branchFor(key, locale, args) {
  const selector = messages[key].plural;
  return selector ? pluralRules.get(locale).select(args[selector]) : "text";
}

export function tokens(template) {
  const segments = [];
  let start = 0;
  for (const match of template.matchAll(variable)) {
    if (start < match.index) segments.push({ text: template.slice(start, match.index) });
    segments.push({ name: match[1] });
    start = match.index + match[0].length;
  }
  if (start < template.length) segments.push({ text: template.slice(start) });
  return segments;
}

export function inspectMessage(key, locale, forms) {
  const required = branchesFor(key, locale);
  if (!isRecord(forms)) return [{ branch: null, detail: "Expected a map of branches." }];
  const issues = [];
  const argNames = Object.keys(messages[key].args);

  for (const branch of Object.keys(forms)) {
    if (!required.includes(branch)) issues.push({ branch, detail: "Unexpected branch." });
  }
  for (const branch of required) {
    const report = (detail) => issues.push({ branch, detail });
    const text = Object.hasOwn(forms, branch) ? forms[branch] : undefined;
    if (typeof text !== "string" || !text.trim()) {
      report("Enter a non-empty translation.");
      continue;
    }
    if (text.length > 480 || /[\r\n]/u.test(text)) report("Use a single line of at most 480 characters.");
    const controls = findDirectionControls(text);
    if (controls.length) {
      const codes = [...new Set(controls.map((hit) => hit.code))].join(", ");
      report("Remove manual directional controls (" + codes + "). The card isolates each parameter by its own reading direction; leave the placeholder text free of LRM/RLM, embedding and isolate marks.");
    }
    const seen = new Set();
    for (const part of tokens(text)) {
      if ("name" in part) {
        if (!argNames.includes(part.name)) report("Unknown placeholder {" + part.name + "}.");
        seen.add(part.name);
      } else if (/[{}]/u.test(part.text)) {
        report("Unpaired or malformed placeholder braces.");
      }
    }
    for (const name of argNames) {
      if (!seen.has(name)) report("Missing placeholder {" + name + "}.");
    }
  }
  return issues;
}

export function validateArgs(key, args) {
  for (const [name, kind] of Object.entries(messages[key].args)) {
    const value = Object.hasOwn(args, name) ? args[name] : undefined;
    const valid = kind === "count" ? Number.isSafeInteger(value) && value >= 0 : typeof value === "string";
    if (!valid) throw new TypeError("Invalid " + kind + " argument: " + name);
  }
}
