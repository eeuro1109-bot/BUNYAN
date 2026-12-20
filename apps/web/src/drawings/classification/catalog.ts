import { boq } from "../../boq/store.ts";
import { categories, choices } from "../bridge.ts";
import { dictionary, type Alias } from "./model.ts";
import { phrase, vocabulary } from "./terms.ts";
export function catalog() {
  return categories().flatMap((c) => [
    {
      category_id: c.id,
      library_item_id: null,
      terms: vocabulary(c.name.ar, c.name.en, true),
    },
    ...choices(c.id).map((i) => ({
      category_id: c.id,
      library_item_id: i.id,
      terms: vocabulary(i.ar, i.en),
    })),
  ]);
}
export type Index = ReturnType<typeof catalog>;
const key = (project: string) =>
  "bunyan.classification.v1:" +
  encodeURIComponent(project === boq.projectId ? boq.storageScope : project);
export function readAliases(project: string) {
  try {
    const entries = dictionary.parse(
      JSON.parse(localStorage.getItem(key(project)) ?? "[]"),
    );
    const index = catalog();
    return entries.filter((a) =>
      index.some(
        (i) =>
          i.category_id === a.category_id &&
          i.library_item_id === a.library_item_id,
      ),
    );
  } catch {
    return [];
  }
}
export function writeAliases(project: string, items: Alias[]) {
  const list = dictionary.parse(items),
    index = catalog();
  if (
    list.some(
      (a) =>
        !phrase(a.term) ||
        !index.some(
          (i) =>
            i.category_id === a.category_id &&
            i.library_item_id === a.library_item_id,
        ),
    )
  )
    throw Error("ID");
  localStorage.setItem(key(project), JSON.stringify(list));
}
