export function asDisplayText(value, fallback = "") {
  if (value == null || value === "") return fallback;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return fallback;
}

export function asScanResult(payload, fallbackMessage = "Scan failed. Please try again.") {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {
      success: false,
      errorType: "INVALID_RESPONSE",
      message: fallbackMessage,
    };
  }

  return {
    ...payload,
    success: payload.success === true || payload.ok === true,
    message: asDisplayText(payload.message, fallbackMessage),
  };
}

export function asFiniteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}
