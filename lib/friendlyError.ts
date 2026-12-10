/** What a reader should see for an auth/network failure. A dropped connection
 *  surfaces as "TypeError: Network request failed" — say it in words. */
export function friendly(e: unknown, fallback: string): string {
  const msg: string = (e as { message?: string } | null)?.message ?? '';
  if (/network|fetch|timed? ?out/i.test(msg)) return "You're offline. Check your connection and try again.";
  if (/rate limit|too many/i.test(msg)) return 'Too many tries. Wait a minute, then try again.';
  return msg || fallback;
}
