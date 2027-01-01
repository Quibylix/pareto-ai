import Decimal from "decimal.js";
import type { MissingField } from "@/lib/pareto";

const MILLION = new Decimal(1_000_000);

export function formatUsd(value: string | number): string {
  let decimal: Decimal;
  try {
    decimal = new Decimal(value);
  } catch {
    return "—";
  }

  if (!decimal.isFinite()) return "—";
  if (decimal.isZero()) return "$0.00";

  const abs = decimal.abs();
  let places = 4;
  if (abs.lt(0.01)) {
    const magnitude = Math.floor(Math.log10(Number(abs.toString())));
    places = Math.min(20, Math.max(6, 2 - magnitude));
  }

  const fixed = decimal.toFixed(places);
  const [whole, fraction = ""] = fixed.split(".");
  const significant = fraction.replace(/0+$/, "");
  if (whole === "0" && significant === "") {
    const [mantissa, exponent] = decimal.toExponential(3).split("e");
    const trimmedMantissa = mantissa.replace(/\.?0+$/, "");
    return `$${trimmedMantissa}e${exponent}`;
  }
  let trimmed = significant;
  if (trimmed.length < 2) trimmed = fraction.slice(0, 2).padEnd(2, "0");

  return `$${whole}.${trimmed}`;
}

export function formatPricePerMillion(pricePerToken: string): string {
  try {
    return formatUsd(new Decimal(pricePerToken).times(MILLION).toString());
  } catch {
    return "—";
  }
}

export function formatAxisCost(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "";
  if (value >= 1000) return `$${Math.round(value)}`;
  if (value >= 1) {
    return `$${value.toFixed(2).replace(/\.?0+$/, "")}`;
  }
  if (value >= 0.01) {
    return `$${value.toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}`;
  }
  return `$${value.toPrecision(3).replace(/0+$/, "").replace(/\.$/, "")}`;
}

export function formatQ(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

export function formatAxisQ(value: number): string {
  if (!Number.isFinite(value)) return "";
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function formatFetchedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown time";

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }

  return `${values.month} ${values.day}, ${values.year}, ${values.hour}:${values.minute} UTC`;
}

export const MISSING_FIELD_LABELS: Record<MissingField, string> = {
  intelligence: "Intelligence",
  promptPrice: "Prompt price",
  completionPrice: "Completion price",
};

export function compareDecimalStrings(a: string, b: string): number {
  try {
    return new Decimal(a).comparedTo(new Decimal(b));
  } catch {
    return Number(a) - Number(b);
  }
}

export function coordinateKey(point: {
  intelligence: number;
  cost: string;
}): string {
  return `${point.intelligence}|${point.cost}`;
}

export function matchesSearch(name: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return name.toLowerCase().includes(needle);
}

export function truncateLabel(value: string, maxLength = 24): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}
