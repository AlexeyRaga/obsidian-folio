export * from "./annotation-obsidian-stub";
export class Notice {
  static messages: string[] = [];
  constructor(message: string, _duration?: number) {
    Notice.messages.push(message);
  }
}
export class Setting {}
export class Modal {}
export class ButtonComponent {}
export function requestUrl(): never {
  throw new Error("Unexpected live network access in a unit test");
}
