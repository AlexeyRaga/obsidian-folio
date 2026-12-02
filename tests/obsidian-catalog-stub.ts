export function requestUrl(): never {
  throw new Error("Unexpected live network access in a unit test");
}
