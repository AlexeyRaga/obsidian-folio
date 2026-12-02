import { Properties } from "../books";
import { Position } from "./model";
/** User-approved first-position classification; no dates or reading sessions are inferred. */
export function readingStatusPatch(
  properties: Properties,
  position?: Position,
): Properties {
  if (!position) return {};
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
      patch.status =
        position.percent === 100
          ? "Finished"
          : position.percent > 0
            ? "Reading"
            : "To read";
      patch["status-source"] = "remarkable-initial";
    }
    return patch;
  }
  // A later zero-to-positive movement is a start signal, only from To read.
  // Later 100% is never a completion signal; terminal/paused states never change.
  if (
    properties.status === "To read" &&
    properties["remarkable-progress"] === 0 &&
    position.percent > 0
  )
    return { status: "Reading", "status-source": "remarkable-progress" };
  return {};
}
