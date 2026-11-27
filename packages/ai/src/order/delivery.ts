/**
 * A student's delivery address (hall and room), as Dine asks for it once and reuses.
 *
 * Every Dine order goes through ONE Prime account, whose profile holds a single saved
 * hall and room. To deliver to the right student, the order flow compares Prime's
 * "📍 Deliver to <hall>, Room <room>?" with the student's address and, when they differ,
 * changes Prime's hall and room first (prime-flow.ts). Everything here is pure text work.
 */

export interface DeliveryAddress {
  /** As Prime lists it, e.g. "Joseph Hall". */
  hall: string;
  /** Normalised room, e.g. "D208". */
  room: string;
}

/** "joseph hall" / "Joseph" / " JOSEPH  Hall " → "joseph". Compare halls by this key. */
export function hallKey(hall: string): string {
  return hall
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*hall$/, "")
    .trim();
}

/** "d 208" / "d-208" / " D208 " → "D208". Rooms are letters and digits only. */
export function normaliseRoom(room: string): string {
  return room.normalize("NFKC").toUpperCase().replace(/[\s\-_/.]/g, "");
}

/** 1–10 letters or digits, at least one digit ("D208", "A12", "304B"). */
const ROOM_SHAPE = /^(?=.*\d)[A-Z0-9]{1,10}$/;

export type AddressCheck = { ok: true; address: DeliveryAddress } | { ok: false; problem: string };

/**
 * Cleans what a student typed or picked. `knownHalls` (the halls Prime offers) makes the
 * hall exact: "joseph" becomes "Joseph Hall"; a hall not on the list is refused rather than guessed.
 */
export function checkAddress(input: { hall?: string; room?: string }, knownHalls?: readonly string[]): AddressCheck {
  const hallIn = (input.hall ?? "").trim();
  if (!hallIn) return { ok: false, problem: "Which hall are you in?" };
  let hall = hallIn;
  if (knownHalls?.length) {
    const hits = knownHalls.filter((h) => hallKey(h) === hallKey(hallIn));
    if (hits.length !== 1) return { ok: false, problem: `I don't know "${hallIn}" as a hall. Pick one from the list.` };
    hall = hits[0];
  }
  const room = normaliseRoom(input.room ?? "");
  if (!room) return { ok: false, problem: "What's your room number?" };
  if (!ROOM_SHAPE.test(room)) return { ok: false, problem: `"${input.room}" doesn't look like a room number. Try something like D208.` };
  return { ok: true, address: { hall, room } };
}

export function sameAddress(a: DeliveryAddress, b: DeliveryAddress): boolean {
  return hallKey(a.hall) === hallKey(b.hall) && normaliseRoom(a.room) === normaliseRoom(b.room);
}

/** "Joseph Hall, Room D208": how Dine and Prime both show an address. */
export function formatAddress(a: DeliveryAddress): string {
  return `${a.hall}, Room ${a.room}`;
}

/** What Prime puts after "Deliver to": "Joseph Hall, Room D208". Null when it has no hall and room. */
export function parseDeliverTo(text: string): DeliveryAddress | null {
  const m = text.match(/^\s*(.+?)\s*,\s*room\s+([A-Za-z0-9][A-Za-z0-9\s\-/]*?)\s*$/i);
  if (!m) return null;
  const room = normaliseRoom(m[2]);
  return room ? { hall: m[1].trim(), room } : null;
}

/** The one-tap question Dine asks before an order when the address is already saved. */
export function confirmAddressText(a: DeliveryAddress): string {
  return `📍 Deliver to ${formatAddress(a)}?`;
}
