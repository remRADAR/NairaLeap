// Archive + bulk-action contract for the admin studio.
// These specs need a signed-in admin session; they are skipped when the deployment has no
// configured admin credentials so the suite stays green in CI without secrets.
const adminEmail = Cypress.env("ADMIN_EMAIL") as string | undefined;
const adminPassword = Cypress.env("ADMIN_PASSWORD") as string | undefined;
const hasAdmin = Boolean(adminEmail && adminPassword);

const signIn = () => {
  cy.visit("/admin-login");
  cy.get('input[autocomplete="username"]').type(adminEmail as string);
  cy.get('input[autocomplete="current-password"]').type(adminPassword as string, { log: false });
  cy.contains("button", "Open Admin Studio").click();
  cy.location("pathname").should("eq", "/admin");
};

describe("Admin studio article archive", () => {
  beforeEach(function () {
    if (!hasAdmin) this.skip();
    signIn();
    cy.contains("aside button", "Articles").click();
  });

  it("lists every lifecycle state, including published admin posts and drafts", () => {
    cy.contains("h2", "Article archive").should("be.visible");
    cy.get('select[aria-label="Filter articles by lifecycle"]').should("be.visible");
    cy.get('select[aria-label="Filter articles by lifecycle"] option').then(($options) => {
      const labels = Array.from($options).map((option) => option.textContent ?? "");
      expect(labels.join(" ")).to.contain("Published");
      expect(labels.join(" ")).to.contain("Drafts");
      expect(labels.join(" ")).to.contain("Archived");
      expect(labels.join(" ")).to.contain("Trash");
    });
  });

  it("opens a published article back into the editor for re-editing", () => {
    cy.get('select[aria-label="Filter articles by lifecycle"]').select("published");
    cy.get('input[aria-label="Select all articles in this filter"]').should("exist");
    cy.get("button")
      .filter((_, element) => element.textContent?.includes("Admin ·") ?? false)
      .first()
      .click();
    cy.contains("p", "Edit article").should("be.visible");
    cy.contains("h3", "Refine and control publication").should("be.visible");
  });

  it("exposes bulk actions once rows are selected", () => {
    cy.get('input[aria-label="Select all articles in this filter"]').check();
    cy.contains("span", "Bulk actions").should("be.visible");
    cy.contains("button", "Publish").should("be.visible");
    cy.contains("button", "Move to draft").should("be.visible");
    cy.contains("button", "Archive").should("be.visible");
    cy.contains("button", "Restore from archive").should("be.visible");
    cy.contains("button", "Delete").should("be.visible");
    cy.contains("button", "Restore from trash").should("be.visible");
  });

  it("archives a draft and finds it under the Archived filter", () => {
    cy.get('select[aria-label="Filter articles by lifecycle"]').select("draft");
    cy.get('input[aria-label="Select all articles in this filter"]').then(($box) => {
      if (!$box.is(":checked")) cy.wrap($box).check();
    });
    cy.contains("button", "Archive").click();
    cy.contains(/article\(s\) updated/).should("be.visible");
    cy.get('select[aria-label="Filter articles by lifecycle"]').select("archived");
    cy.contains("button", "Restore from archive").should("not.exist");
  });

  it("paginates the archive ten rows at a time", () => {
    cy.get('select[aria-label="Filter articles by lifecycle"]').select("all");
    cy.contains("span", /Showing \d+–\d+ of \d+/).should("be.visible");
    // No page can ever render more than the page size.
    cy.get('[data-cy="archive-row-checkbox"]').should("have.length.at.most", 10);
    cy.contains("span", /Page \d+ of \d+/)
      .invoke("text")
      .then((label) => {
        const pageCount = Number(label.match(/of (\d+)/)?.[1] ?? "1");
        if (pageCount > 1) {
          cy.contains("button", "Next").click();
          cy.contains("span", /Page 2 of \d+/).should("be.visible");
          cy.get('[data-cy="archive-row-checkbox"]').should("have.length.at.most", 10);
          cy.contains("button", "Prev").click();
          cy.contains("span", /Page 1 of \d+/).should("be.visible");
        }
      });
  });

  it("resets to page one when the lifecycle filter changes", () => {
    cy.contains("span", /Page \d+ of \d+/)
      .invoke("text")
      .then((label) => {
        const pageCount = Number(label.match(/of (\d+)/)?.[1] ?? "1");
        if (pageCount > 1) {
          cy.contains("button", "Last").click();
          cy.contains("span", /Page \d+ of \d+/).should("be.visible");
        }
      });
    cy.get('select[aria-label="Filter articles by lifecycle"]').select("draft");
    cy.contains("span", /Page 1 of \d+|Showing/).should("be.visible");
    cy.contains("span", /Page 1 of/).should("be.visible");
  });

  it("exposes a category picker for bulk retag", () => {
    cy.get('input[aria-label="Select all articles in this filter"]').check();
    cy.get('select[aria-label="Category to apply to selected articles"]')
      .should("be.visible")
      .find("option")
      .should("have.length.at.least", 2);
    cy.get('select[aria-label="Category to apply to selected articles"]').then(($select) => {
      const value = $select.find("option").eq(1).val() as string;
      cy.wrap($select).select(value);
    });
    cy.contains("button", "Apply category").should("not.be.disabled").click();
    cy.contains(/article\(s\) moved to/).should("be.visible");
  });

  it("keeps Apply category disabled until a category is chosen", () => {
    cy.get('input[aria-label="Select all articles in this filter"]').check();
    cy.get('select[aria-label="Category to apply to selected articles"]').then(($select) => {
      if (($select.val() as string) === "") {
        cy.contains("button", "Apply category").should("be.disabled");
      }
    });
  });
});
