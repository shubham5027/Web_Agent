/**
 * Deterministic tour date/slot validation, conflict detection, and receipt generation.
 * Pure ES module — never delegates date math or booking validation to an LLM.
 */

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_SLOT_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Validate a requested tour date (YYYY-MM-DD) against a reference date.
 * @param {string} dateStr
 * @param {string} [referenceDateStr] - YYYY-MM-DD; defaults to today UTC.
 * @returns {{ ok: boolean, reason?: string, date?: string }}
 */
export function validateTourDate(dateStr, referenceDateStr) {
  if (typeof dateStr !== "string" || !ISO_DATE_RE.test(dateStr)) {
    return { ok: false, reason: "Date must be in YYYY-MM-DD format." };
  }
  const [, yStr, mStr, dStr] = ISO_DATE_RE.exec(dateStr);
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return { ok: false, reason: "Invalid calendar date." };
  }

  const refStr =
    typeof referenceDateStr === "string" && ISO_DATE_RE.test(referenceDateStr)
      ? referenceDateStr
      : new Date().toISOString().slice(0, 10);

  if (dateStr < refStr) {
    return { ok: false, reason: `Tour date ${dateStr} cannot be in the past (reference: ${refStr}).` };
  }

  return { ok: true, date: dateStr };
}

/**
 * Validate a tour time slot (HH:MM) against available slots.
 * @param {string} slotStr
 * @param {string[]} [availableSlots]
 * @returns {{ ok: boolean, reason?: string, slot?: string }}
 */
export function validateTourSlot(slotStr, availableSlots) {
  if (typeof slotStr !== "string" || !TIME_SLOT_RE.test(slotStr)) {
    return { ok: false, reason: "Time slot must be in 24-hour HH:MM format." };
  }
  if (Array.isArray(availableSlots) && availableSlots.length > 0 && !availableSlots.includes(slotStr)) {
    return {
      ok: false,
      reason: `Slot ${slotStr} is unavailable. Available slots: ${availableSlots.join(", ")}.`,
    };
  }
  return { ok: true, slot: slotStr };
}

/**
 * Check whether a booking conflicts with existing active bookings.
 * @param {Array<{ propertyId: string, date: string, slot: string, status?: string }>} existingBookings
 * @param {{ propertyId: string, date: string, slot: string }} candidate
 * @returns {boolean}
 */
export function hasBookingConflict(existingBookings, candidate) {
  if (!Array.isArray(existingBookings)) return false;
  return existingBookings.some(
    (b) =>
      b &&
      b.status !== "cancelled" &&
      b.propertyId === candidate.propertyId &&
      b.date === candidate.date &&
      b.slot === candidate.slot
  );
}

/**
 * Deterministic FNV-1a 32-bit hex digest for reproducible demo booking codes.
 * @param {string} input
 * @returns {string}
 */
function deterministicCode(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, "0");
}

/**
 * Validate inputs and create a deterministic tour booking receipt.
 * @param {object} params
 * @returns {{ ok: boolean, reason?: string, receipt?: object }}
 */
export function createBookingReceipt(params = {}) {
  const {
    propertyId,
    propertyName,
    origin,
    visitorName,
    date,
    slot,
    availableSlots,
    existingBookings = [],
    referenceDate,
    createdAt,
  } = params;

  if (!propertyId || typeof propertyId !== "string") {
    return { ok: false, reason: "propertyId is required." };
  }
  if (!visitorName || typeof visitorName !== "string" || visitorName.trim().length < 2) {
    return { ok: false, reason: "visitorName must be at least 2 characters." };
  }

  const dateCheck = validateTourDate(date, referenceDate);
  if (!dateCheck.ok) return dateCheck;

  const slotCheck = validateTourSlot(slot, availableSlots);
  if (!slotCheck.ok) return slotCheck;

  if (hasBookingConflict(existingBookings, { propertyId, date, slot })) {
    return { ok: false, reason: `Slot ${date} ${slot} for ${propertyId} is already booked.` };
  }

  const cleanName = visitorName.trim();
  const seed = `${propertyId}|${date}|${slot}|${cleanName}`;
  const code = deterministicCode(seed);

  return {
    ok: true,
    receipt: {
      bookingId: `LP-TOUR-${code}`,
      confirmationCode: `CONF-${code.slice(0, 6)}`,
      propertyId,
      propertyName: propertyName || propertyId,
      origin: origin || null,
      visitorName: cleanName,
      date,
      slot,
      status: "confirmed",
      createdAt: createdAt || new Date().toISOString(),
    },
  };
}
