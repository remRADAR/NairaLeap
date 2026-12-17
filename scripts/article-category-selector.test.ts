// Article editor category selector tests. The editor's selectors must start at the purple Level 2
// listings, exclude the ALL-CAPS Level 1 section headings, populate children from the selected
// parent only, and restore existing articles' saved selections (including legacy ones).
import { describe, expect, test } from "bun:test";

import { EDITORIAL_CATEGORIES } from "../src/data/wordpressCategories";
import {
  childCategoriesOf,
  deriveParentIdFromValues,
  sectionHeadingCategories,
  selectableParentCategories,
} from "../src/features/editorial/taxonomy";

const headings = sectionHeadingCategories(EDITORIAL_CATEGORIES);
const parents = selectableParentCategories(EDITORIAL_CATEGORIES);

describe("article editor category selectors", () => {
  test("the taxonomy really has three levels to select from", () => {
    expect(headings.length).toBeGreaterThan(0);
    expect(parents.length).toBeGreaterThan(0);
    const withChildren = parents.filter(
      (parent) => childCategoriesOf(EDITORIAL_CATEGORIES, parent.id).length > 0,
    );
    expect(withChildren.length).toBeGreaterThan(0);
  });

  test("ALL-CAPS section headings are excluded from the parent options", () => {
    const headingIds = new Set(headings.map((heading) => heading.id));
    for (const parent of parents) {
      expect(headingIds.has(parent.id)).toBe(false);
    }
    // The mandate's example: HUMAN DEVELOPMENT must never be selectable in the editor.
    expect(parents.some((parent) => parent.name === "HUMAN DEVELOPMENT")).toBe(false);
  });

  test("purple Level 2 listings are the parent options, by name", () => {
    expect(parents.some((parent) => parent.name === "Education")).toBe(true);
    expect(parents.some((parent) => parent.name === "Agriculture")).toBe(true);
  });

  test("children populate only from the selected parent", () => {
    const education = parents.find((parent) => parent.name === "Education");
    expect(education).toBeDefined();
    const children = childCategoriesOf(EDITORIAL_CATEGORIES, education!.id);
    expect(children.length).toBeGreaterThan(0);
    expect(children.some((child) => child.name === "Scholarships")).toBe(true);
    for (const child of children) {
      expect(child.parent).toBe(education!.id);
    }

    // No child of another parent may appear under Education.
    const otherParents = parents.filter((parent) => parent.id !== education!.id);
    const otherChildIds = new Set(
      otherParents.flatMap((parent) =>
        childCategoriesOf(EDITORIAL_CATEGORIES, parent.id).map((child) => child.id),
      ),
    );
    for (const child of children) {
      expect(otherChildIds.has(child.id)).toBe(false);
    }
  });

  test("child options are empty for a parent with no children (select stays disabled)", () => {
    const withoutChildren = parents.find(
      (parent) => childCategoriesOf(EDITORIAL_CATEGORIES, parent.id).length === 0,
    );
    if (withoutChildren) {
      expect(childCategoriesOf(EDITORIAL_CATEGORIES, withoutChildren.id)).toEqual([]);
    }
    expect(childCategoriesOf(EDITORIAL_CATEGORIES, 0)).toEqual([]);
  });

  test("an existing article filed under a Level 2 category restores that parent", () => {
    const education = parents.find((parent) => parent.name === "Education");
    expect(deriveParentIdFromValues(EDITORIAL_CATEGORIES, [education!.id])).toBe(education!.id);
  });

  test("an existing article filed under a Level 3 child restores its parent and child", () => {
    const education = parents.find((parent) => parent.name === "Education");
    const scholarships = childCategoriesOf(EDITORIAL_CATEGORIES, education!.id).find(
      (child) => child.name === "Scholarships",
    );
    expect(scholarships).toBeDefined();
    expect(deriveParentIdFromValues(EDITORIAL_CATEGORIES, [education!.id, scholarships!.id])).toBe(
      education!.id,
    );
    expect(deriveParentIdFromValues(EDITORIAL_CATEGORIES, [scholarships!.id])).toBe(education!.id);
  });

  test("a legacy ALL-CAPS selection does not select a wrong parent and is left untouched", () => {
    const humanDevelopment = headings.find((heading) => heading.name === "HUMAN DEVELOPMENT");
    expect(humanDevelopment).toBeDefined();
    expect(deriveParentIdFromValues(EDITORIAL_CATEGORIES, [humanDevelopment!.id])).toBe(0);
    expect(deriveParentIdFromValues(EDITORIAL_CATEGORIES, [])).toBe(0);
    expect(deriveParentIdFromValues(EDITORIAL_CATEGORIES, [999999])).toBe(0);
  });

  test("every parent's children belong to exactly that parent across the whole taxonomy", () => {
    for (const parent of parents) {
      for (const child of childCategoriesOf(EDITORIAL_CATEGORIES, parent.id)) {
        expect(child.parent).toBe(parent.id);
      }
    }
  });

  test("saved selections keep the full path the public site displays", () => {
    const education = parents.find((parent) => parent.name === "Education");
    const scholarships = childCategoriesOf(EDITORIAL_CATEGORIES, education!.id).find(
      (child) => child.name === "Scholarships",
    );
    expect(scholarships?.path).toEqual(education!.path.concat("Scholarships"));
  });
});
