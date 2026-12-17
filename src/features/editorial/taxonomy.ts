import type { StudioCategory } from "./studio";

/**
 * The editorial taxonomy has three levels:
 *
 *  1. ALL-CAPS section headings (parent 0) — e.g. HUMAN DEVELOPMENT.
 *  2. Purple category listings under a heading — e.g. Education.
 *  3. Child categories under a purple listing — e.g. Scholarships.
 *
 * The article editor's selectors start at Level 2: the ALL-CAPS headings stay out of the editor
 * (they remain fully manageable in Category Studio and in the underlying taxonomy), Level 2
 * becomes the selectable parent, and Level 3 the selectable child.
 */

export function sectionHeadingCategories(categories: StudioCategory[]): StudioCategory[] {
  return categories.filter((category) => category.parent === 0);
}

/** The purple Level 2 listings: the only selectable parents in the article editor. */
export function selectableParentCategories(categories: StudioCategory[]): StudioCategory[] {
  const headings = sectionHeadingCategories(categories);
  return categories.filter(
    (category) =>
      category.parent !== 0 && headings.some((heading) => heading.id === category.parent),
  );
}

/** Direct children of one category — never children of another parent. */
export function childCategoriesOf(
  categories: StudioCategory[],
  parentId: number,
): StudioCategory[] {
  if (!parentId) return [];
  return categories.filter((category) => category.parent === parentId);
}

/**
 * Derive the editor's parent selection from an article's saved category ids so editing opens on
 * the right branch. A saved id may be a purple category itself, or a child whose parent is one. A
 * saved ALL-CAPS section heading (a legacy selection from before the editor started at Level 2)
 * is not representable in these selectors, so it is skipped and the saved ids stay untouched
 * until the administrator picks a purple category.
 */
export function deriveParentIdFromValues(categories: StudioCategory[], values: number[]): number {
  for (const id of values) {
    const category = categories.find((item) => item.id === id);
    if (!category || category.parent === 0) continue;
    const parent = categories.find((item) => item.id === category.parent);
    if (parent && parent.parent === 0) return category.id;
    return category.parent;
  }
  return 0;
}
