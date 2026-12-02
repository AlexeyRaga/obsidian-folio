export const normalizePath = (path: string): string =>
  path.replace(/\\/g, "/").replace(/\/{2,}/g, "/");
