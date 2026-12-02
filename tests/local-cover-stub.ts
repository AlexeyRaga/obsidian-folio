export * from "./annotation-obsidian-stub";
export function requestUrl(): never {
  throw new Error("Local covers must never use the network");
}
