import { Properties } from "../books";
import { Position } from "./model";
/** User-approved first-position classification; no dates or reading sessions are inferred. */
export function readingStatusPatch(
  properties: Properties,
  position?: Position,
): Properties {
  if (!position) return {};
  const atStart = position.page === 1;
  const first = properties["remarkable-progress-initialized"] !== true;
  if (first) {
    const patch: Properties = { "remarkable-progress-initialized": true };
    // Only unset/default status is eligible for initial classification. Existing
    // explicit/unknown values remain authoritative without a trusted default origin.
    if (
      !("status" in properties) ||
      (properties.status === "To read" &&
        properties["status-source"] === "default")
    ) {
      patch.status = atStart
        ? "To read"
        : position.page === position.count
          ? "Finished"
          : "Reading";
      patch["status-source"] = "remarkable-initial";
    }
    return patch;
  }
  // A later zero-to-positive movement is a start signal, only from To read.
  // Later 100% is never a completion signal; terminal/paused states never change.
  const previousPage = properties["remarkable-page"];
  const previousCount = properties["remarkable-page-count"];
  const wasAtStart =
    typeof previousPage === "number" &&
    typeof previousCount === "number" &&
    Number.isInteger(previousPage) &&
    Number.isInteger(previousCount) &&
    previousPage >= 1 &&
    previousPage <= previousCount
      ? previousPage === 1
      : properties["remarkable-progress"] === 0;
  if (properties.status === "To read" && wasAtStart && !atStart)
    return { status: "Reading", "status-source": "remarkable-progress" };
  return {};
}
