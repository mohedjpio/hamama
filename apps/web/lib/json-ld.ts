/**
 * JSON for a <script type="application/ld+json"> block.
 *
 * The block is injected with dangerouslySetInnerHTML, so the string is not
 * HTML-escaped by React. `JSON.stringify` does not escape `<`, `>` or `&`, which
 * means a tenant-controlled value containing `</script>` would close the element
 * early and everything after it would be parsed as live markup. Escaping those
 * characters as `\uXXXX` keeps the value identical for any JSON parser (a
 * JSON-LD consumer still sees the original text) and makes the closing tag
 * impossible to spell inside the element.
 */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
