// Google Analytics 4 switch. Off unless WS_GA_ID is a measurement ID.
const GA_ID_RE = /^G-[A-Z0-9]{4,20}$/;

export function parseGaId(raw: string | undefined): string | null {
  const v = (raw ?? '').trim();
  return GA_ID_RE.test(v) ? v : null;
}
