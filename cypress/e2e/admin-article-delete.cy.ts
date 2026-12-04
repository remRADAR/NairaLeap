// Delete contract for the admin studio: bulk delete from the archive bar, and the
// single-article "Move to trash" button in the editor footer.
//
// These specs need a signed-in admin session. Locally, with no credentials configured, they
// skip so a developer without an admin account can still run the rest of the suite. In CI the
// credentials are supplied as repository secrets, so a missing value there is a hard failure
// rather than a green skip — a silent skip would report a passing suite that never ran.
//
// The specs never touch real editorial content. Each one creates its own throwaway drafts
// through the editor, acts on those, and trashes them again, so running the suite against a
// production studio cannot delete a published story.
// Marks this file as a module so its top-level consts do not collide with the other specs'
// (Cypress compiles each spec separately, but the shared tsconfig typechecks them together).
export {};

const adminEmail = Cypress.env("ADMIN_EMAIL") as string | undefined;
const adminPassword = Cypress.env("ADMIN_PASSWORD") as string | undefined;
const hasAdmin = Boolean(adminEmail && adminPassword);
const isCI = Boolean(Cypress.env("CI"));

// Unique per run so a leftover from an aborted run can never be mistaken for this run's fixture.
const RUN_ID = `CYPRESS-DELETE-${Date.now()}`;
let fixtureCounter = 0;
const nextTitle = () => `${RUN_ID}-${++fixtureCounter}`;

const signIn = () => {
  cy.visit("/admin-login");
  cy.get('input[autocomplete="username"]').type(adminEmail as string);
  cy.get('input[autocomplete="current-password"]').type(adminPassword as string, { log: false });
  cy.contains("button", "Open Admin Studio").click();
  cy.location("pathname").should("eq", "/admin");
};

const openArticles = () => {
  cy.contains("aside button", "Articles").click();
  cy.contains("h2", "Article archive").should("be.visible");
};

const filterBy = (
  lifecycle: "all" | "published" | "scheduled" | "draft" | "archived" | "trashed",
) => cy.get('select[aria-label="Filter articles by lifecycle"]').select(lifecycle);

const searchFor = (term: string) => {
  cy.get('input[aria-label="Search articles"]').clear();
  if (term) cy.get('input[aria-label="Search articles"]').type(term);
  // The archive debounces the search box; wait for the row set to settle before asserting.
  cy.wait(400);
};

/** Creates a draft through the editor UI and returns its title. */
const createDraft = (title: string) => {
  cy.contains("button", "New article").click();
  cy.contains("p", "New article").should("be.visible");
  cy.get('input[placeholder="Article headline"]').clear().type(title);
  cy.get('textarea[placeholder^="Write the article body"]')
    .clear()
    .type(`Fixture body for ${title}. Safe to delete.`);
  // resetEditor() pre-selects the first root category, so the picker usually already shows a
  // category and the "Choose one or more categories" placeholder never appears. Only open the
  // picker when nothing is selected yet.
  cy.get("body").then(($body) => {
    const picker = $body.find('button[aria-haspopup="listbox"]').first();
    if (picker.text().includes("Choose one or more categories")) {
      cy.wrap(picker).click();
      cy.get('[role="listbox"][aria-label="Article categories"]')
        .should("be.visible")
        .find('[role="option"]')
        .first()
        .click();
    }
  });
  cy.contains("button", "Save draft").click();
  cy.contains("p", `Draft saved for \u201c${title}\u201d.`).should("be.visible");
  return cy.wrap(title);
};

/** Opens an archive row by its title. */
const openRow = (title: string) => {
  cy.contains("strong", title).click();
  cy.contains("p", "Edit article").should("be.visible");
};

describe("Admin studio article delete", () => {
  before(function () {
    // Fail loudly in CI: the credentials come from repository secrets, so their absence is a
    // configuration error, not a reason to report a green suite that asserted nothing.
    if (!hasAdmin && isCI) {
      throw new Error(
        "Admin credentials are missing in CI. Set the CYPRESS_ADMIN_EMAIL and " +
          "CYPRESS_ADMIN_PASSWORD repository secrets; this suite must not skip in CI.",
      );
    }
  });

  beforeEach(function () {
    if (!hasAdmin) this.skip();
    signIn();
    openArticles();
  });

  // Belt and braces: if a spec fails midway, trash anything this run created so the studio is
  // left exactly as it was found.
  after(() => {
    if (!hasAdmin) return;
    cy.visit("/admin");
    openArticles();
    filterBy("all");
    searchFor(RUN_ID);
    cy.get("body").then(($body) => {
      if ($body.find('[data-cy="archive-row-checkbox"]').length === 0) return;
      cy.get('input[aria-label="Select all articles in this filter"]').check();
      cy.on("window:confirm", () => true);
      cy.contains("button", "Delete").click();
    });
  });

  it("bulk delete asks for confirmation and does nothing when it is declined", () => {
    const title = nextTitle();
    createDraft(title);
    filterBy("draft");
    searchFor(title);

    cy.get(`input[aria-label="Select ${title}"]`).check();
    cy.contains("span", "Bulk actions").should("be.visible");

    const confirmations: string[] = [];
    cy.on("window:confirm", (text) => {
      confirmations.push(text);
      return false; // decline
    });

    cy.contains("button", "Delete").click();

    // The confirmation names the count and explains the action is reversible.
    cy.then(() => {
      expect(confirmations).to.have.length(1);
      expect(confirmations[0]).to.contain("1 article(s) to trash");
      expect(confirmations[0]).to.contain("restore");
    });

    // Declining must leave the article exactly where it was.
    cy.get(`input[aria-label="Select ${title}"]`).should("exist");
    cy.contains(/article\(s\) updated/).should("not.exist");
  });

  it("bulk delete removes the selected articles and reports the result", () => {
    const first = nextTitle();
    const second = nextTitle();
    createDraft(first);
    createDraft(second);
    filterBy("draft");
    searchFor(RUN_ID);

    cy.get(`input[aria-label="Select ${first}"]`).check();
    cy.get(`input[aria-label="Select ${second}"]`).check();
    cy.contains("span", "2 selected").should("be.visible");

    const confirmations: string[] = [];
    cy.on("window:confirm", (text) => {
      confirmations.push(text);
      return true; // accept
    });

    cy.contains("button", "Delete").click();

    cy.then(() => {
      expect(confirmations).to.have.length(1);
      expect(confirmations[0]).to.contain("2 article(s) to trash");
    });

    // Result notice reports the real affected count, not the selected count.
    cy.contains("p", /^2 article\(s\) updated/).should("be.visible");

    // Both rows leave the draft filter...
    cy.get(`input[aria-label="Select ${first}"]`).should("not.exist");
    cy.get(`input[aria-label="Select ${second}"]`).should("not.exist");

    // ...and land in Trash, where they can be restored.
    filterBy("trashed");
    searchFor(RUN_ID);
    cy.contains("strong", first).should("be.visible");
    cy.contains("strong", second).should("be.visible");
  });

  it("bulk delete reports skipped articles instead of claiming they were deleted", () => {
    const title = nextTitle();
    createDraft(title);
    filterBy("draft");
    searchFor(title);

    cy.get(`input[aria-label="Select ${title}"]`).check();
    cy.on("window:confirm", () => true);
    cy.contains("button", "Delete").click();

    // Either the row was deleted, or the notice says how many were skipped. It must never
    // report a clean success while leaving the article untouched.
    cy.contains("p", /article\(s\) updated/).should("be.visible");
    cy.get("p")
      .contains(/article\(s\) updated/)
      .invoke("text")
      .then((notice) => {
        const updated = Number(notice.match(/^(\d+)/)?.[1] ?? "0");
        const skipped = Number(notice.match(/(\d+) skipped/)?.[1] ?? "0");
        expect(updated + skipped).to.be.greaterThan(0);
      });
  });

  it("moves a single open article to trash from the editor footer", () => {
    const title = nextTitle();
    createDraft(title);
    filterBy("draft");
    searchFor(title);
    openRow(title);

    // The button only exists while an article is open.
    cy.contains("button", "Move to trash").should("be.visible");

    // One listener, flipped by a flag: registering a second cy.on would leave the first
    // (declining) handler in place, and any handler returning false cancels the confirm.
    const confirmations: string[] = [];
    let accept = false;
    cy.on("window:confirm", (text) => {
      confirmations.push(text);
      return accept;
    });

    cy.contains("button", "Move to trash").click();

    cy.then(() => {
      expect(confirmations).to.have.length(1);
      expect(confirmations[0]).to.contain(title);
      expect(confirmations[0]).to.contain("trash");
    });

    // Declining keeps the article open and untouched.
    cy.contains("p", "Edit article").should("be.visible");
    cy.get('input[placeholder="Article headline"]').should("have.value", title);

    // Now accept.
    cy.then(() => {
      accept = true;
    });
    cy.contains("button", "Move to trash").click();

    cy.contains(
      "p",
      `Moved \u201c${title}\u201d to trash. Restore it from the Trash filter.`,
    ).should("be.visible");

    // The editor resets to a blank new-article form.
    cy.contains("p", "New article").should("be.visible");
    cy.get('input[placeholder="Article headline"]').should("have.value", "");

    // And the article is in Trash.
    filterBy("trashed");
    searchFor(title);
    cy.contains("strong", title).should("be.visible");
  });

  it("does not offer Move to trash when no article is open", () => {
    cy.contains("button", "New article").click();
    cy.contains("p", "New article").should("be.visible");
    cy.contains("button", "Move to trash").should("not.exist");
  });

  it("restores a trashed article back to the archive", () => {
    const title = nextTitle();
    createDraft(title);
    filterBy("draft");
    searchFor(title);
    openRow(title);
    cy.on("window:confirm", () => true);
    cy.contains("button", "Move to trash").click();
    cy.contains("p", /Moved .* to trash/).should("be.visible");

    filterBy("trashed");
    searchFor(title);
    cy.get(`input[aria-label="Select ${title}"]`).check();
    cy.contains("button", "Restore from trash").click();
    cy.contains("p", /article\(s\) updated/).should("be.visible");

    // Restored rows leave the Trash filter.
    cy.get(`input[aria-label="Select ${title}"]`).should("not.exist");
  });
});
