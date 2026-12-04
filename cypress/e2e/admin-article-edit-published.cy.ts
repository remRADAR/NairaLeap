// Edit contract for the admin studio: a previously published article must open from the
// archive with its real content, accept an edit to its title and body, save, and stay
// published — never silently left archived.
//
// These specs need a signed-in admin session. Locally, with no credentials configured, they
// skip so a developer without an admin account can still run the rest of the suite. In CI the
// credentials are supplied as repository secrets, so a missing value there is a hard failure
// rather than a green skip — a silent skip would report a passing suite that never ran.
//
// The specs never touch real editorial content. Each one publishes its own throwaway article
// through the editor, edits that, and trashes it again, so running the suite against a
// production studio cannot alter a real published story. The one exception is the legacy
// read-only check, which opens an imported article and asserts its content loads without
// ever saving it.
// Marks this file as a module so its top-level consts do not collide with the other specs'
// (Cypress compiles each spec separately, but the shared tsconfig typechecks them together).
export {};

const adminEmail = Cypress.env("ADMIN_EMAIL") as string | undefined;
const adminPassword = Cypress.env("ADMIN_PASSWORD") as string | undefined;
const hasAdmin = Boolean(adminEmail && adminPassword);
const isCI = Boolean(Cypress.env("CI"));

// Unique per run so a leftover from an aborted run can never be mistaken for this run's fixture.
const RUN_ID = `CYPRESS-PUBLISH-${Date.now()}`;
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

const headline = () => cy.get('input[placeholder="Article headline"]');
const body = () => cy.get('textarea[placeholder^="Write the article body"]');

/** Opens an archive row by its title. */
const openRow = (title: string) => {
  cy.contains("strong", title).click();
  cy.contains("p", "Edit article").should("be.visible");
};

/**
 * Creates an article through the editor and publishes it, returning its title.
 * Publishing (rather than saving a draft) is what makes it a "previously published" article.
 */
const createPublished = (title: string, bodyText: string) => {
  cy.contains("button", "New article").click();
  cy.contains("p", "New article").should("be.visible");
  headline().clear().type(title);
  body().clear().type(bodyText);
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
  cy.contains("button", "Publish now").click();
  cy.contains("p", `Published \u201c${title}\u201d.`).should("be.visible");
  return cy.wrap(title);
};

describe("Admin studio edit of a previously published article", () => {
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

  it("opens a published article with its existing content loaded", () => {
    const title = nextTitle();
    const originalBody = `Original body for ${title}. Safe to edit.`;
    createPublished(title, originalBody);

    filterBy("published");
    searchFor(title);
    cy.contains("strong", title).should("be.visible");
    openRow(title);

    // The editor must show the stored content, not a blank form.
    headline().should("have.value", title);
    body().should("have.value", originalBody);
    // And it must know the article is published, not a fresh draft.
    cy.contains("span", "Current: published").should("be.visible");
  });

  it("saves an edit to a published article and keeps it published", () => {
    const title = nextTitle();
    const editedTitle = `${title}-EDITED`;
    const originalBody = `Original body for ${title}. Safe to edit.`;
    const editedBody = `Edited body for ${title}. This must persist.`;
    createPublished(title, originalBody);

    filterBy("published");
    searchFor(title);
    openRow(title);

    // Edit both the title and the body.
    headline().clear().type(editedTitle);
    body().clear().type(editedBody);
    cy.contains("button", "Publish now").click();

    // The save reports the new title, which proves the server accepted the edit.
    cy.contains("p", `Published \u201c${editedTitle}\u201d.`).should("be.visible");
    cy.contains("span", "Current: published").should("be.visible");

    // Reload so the assertion reads what the server stored, not React state.
    cy.reload();
    openArticles();
    filterBy("published");
    searchFor(editedTitle);

    // The edited title is in the published archive...
    cy.contains("strong", editedTitle).should("be.visible");
    // ...and the old title is gone, so the edit replaced rather than duplicated the row.
    // Exact match: `title` is a prefix of `editedTitle`, so cy.contains would match the new row.
    cy.get("strong")
      .filter((_, el) => (el.textContent ?? "").trim() === title)
      .should("not.exist");

    // Re-open it: the edited body must have persisted.
    openRow(editedTitle);
    headline().should("have.value", editedTitle);
    body().should("have.value", editedBody);
    cy.contains("span", "Current: published").should("be.visible");
  });

  it("does not leave an edited published article in the archived filter", () => {
    const title = nextTitle();
    const editedTitle = `${title}-EDITED`;
    createPublished(title, `Original body for ${title}. Safe to edit.`);

    filterBy("published");
    searchFor(title);
    openRow(title);
    headline().clear().type(editedTitle);
    cy.contains("button", "Publish now").click();
    cy.contains("p", `Published \u201c${editedTitle}\u201d.`).should("be.visible");

    // The regression this guards: publishing an archived article used to leave archived_at set,
    // so the article vanished from the public feed and sat in Archived forever.
    filterBy("archived");
    searchFor(editedTitle);
    cy.contains("strong", editedTitle).should("not.exist");

    // It is still published.
    filterBy("published");
    searchFor(editedTitle);
    cy.contains("strong", editedTitle).should("be.visible");
  });

  it("keeps an untouched body intact when only the title is edited", () => {
    const title = nextTitle();
    const editedTitle = `${title}-RETITLED`;
    const originalBody = `Body that must survive a title-only edit for ${title}.`;
    createPublished(title, originalBody);

    filterBy("published");
    searchFor(title);
    openRow(title);

    // Change only the headline; leave the body exactly as loaded.
    headline().clear().type(editedTitle);
    cy.contains("button", "Publish now").click();
    cy.contains("p", `Published \u201c${editedTitle}\u201d.`).should("be.visible");

    cy.reload();
    openArticles();
    filterBy("published");
    searchFor(editedTitle);
    openRow(editedTitle);

    // The body was sent back as originalContent, so it must be byte-for-byte unchanged.
    body().should("have.value", originalBody);
  });

  it("loads an imported legacy article's content without modifying it", () => {
    // Read-only: this opens a real imported story and asserts its content loads, but never
    // saves, so no production content is altered.
    filterBy("published");
    searchFor("");

    // Find the first imported row. `this.skip()` is not available inside a .then() callback
    // (no Mocha context there), so the absence of imported stories is handled by returning
    // early and letting the assertions below be skipped via a guard flag.
    let hasLegacy = false;
    cy.get("body").then(($body) => {
      const legacyRow = $body
        .find("button")
        .filter((_, el) => Cypress.$(el).text().includes("Imported (WordPress)"))
        .first();
      if (legacyRow.length === 0) return;
      hasLegacy = true;
      cy.wrap(legacyRow).click();
    });

    cy.then(() => {
      if (!hasLegacy) {
        // No imported stories on this deployment; nothing to assert.
        cy.log("No imported legacy articles found; skipping the legacy content check.");
        return;
      }
      cy.contains("p", "Edit article").should("be.visible");
      // The legacy article's own content must be in the editor, not an empty form.
      headline().invoke("val").should("not.be.empty");
      body().invoke("val").should("not.be.empty");
      // The studio tells the admin that saving will create a managed override.
      cy.contains("p", /imported legacy article/i).should("be.visible");
    });
  });
});
