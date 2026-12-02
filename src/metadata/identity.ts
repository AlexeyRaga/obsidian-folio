import { Properties } from "../books";
import { same } from "./catalog";

/** Local file identity, device identity and catalog identities are independent. */
export const BOOK_IDENTITY_FIELDS = [
  "remarkable-uuid",
  "litres-work-id",
  "litres-edition-id",
  "openlibrary-work-id",
  "openlibrary-edition-id",
] as const;

export function assertBookIdentity(
  current: Properties,
  expected: Properties,
): void {
  if (
    current.type !== "book" ||
    BOOK_IDENTITY_FIELDS.some((key) => !same(current[key], expected[key]))
  )
    throw new Error("Book identity changed after preview. Review it again.");
}
