export * from "./annotation-obsidian-stub";
export class Notice {
  constructor(_message: string, _duration?: number) {}
}
export class Setting {}
export class ButtonComponent {}
export function requestUrl(): never {
  throw new Error("Unexpected live network access in a unit test");
}
