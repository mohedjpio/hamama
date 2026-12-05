/** tz-lookup ships no types: coordinates in, IANA zone name out, fully offline. */
declare module 'tz-lookup' {
  export default function tzLookup(latitude: number, longitude: number): string;
}
