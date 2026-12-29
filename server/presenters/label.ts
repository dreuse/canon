import type { Label } from "@server/models";

/**
 * Serializes a label for the API.
 *
 * @param label the label to present.
 * @returns the serialized label.
 */
export default function presentLabel(label: Label) {
  return {
    id: label.id,
    name: label.name,
    group: label.group,
    createdAt: label.createdAt,
    updatedAt: label.updatedAt,
  };
}
