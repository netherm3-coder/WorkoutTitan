/** A web address: http or https, a host with a dot, no spaces. */
const WEB_ADDRESS = /^https?:\/\/[^\s/?#]+\.[^\s/?#]+(?:[/?#]\S*)?$/i;

/**
 * What was typed as a link, as an address the browser can open. One without its scheme,
 * `youtu.be/abc`, gets `https://` in front. `null` for anything that still is no web address.
 */
export function webAddress(typed: string): string | null {
  const text = typed.trim();
  const link = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  return WEB_ADDRESS.test(link) ? link : null;
}
