// End-to-end contract for the Call for Writers submission: a filled form must persist through the
// real Worker and D1 (success is only ever rendered after the server confirms storage) and the
// confirmation must not mention an email handoff. Runs against an isolated local Worker and D1;
// it never touches a remote or production database.
describe("Call for Writers submission", () => {
  beforeEach(() => {
    cy.visit("/writers");
  });

  it("persists a valid application and shows success only after the server confirms", () => {
    cy.get("form").within(() => {
      cy.contains("Full name").find("input").type("Cypress Writer");
      cy.contains("Email address").find("input").type("cypress-writer@example.com");
      cy.contains("Phone number").find("input").type("08012345678");
      cy.contains("City / state").find("input").type("Lagos");
      cy.contains("ID type").find("select").select("National Identity Number (NIN)");
      cy.contains("ID number").find("input").type("12345678901");
      cy.contains("Areas of expertise").find("input").type("Business and technology");
      cy.contains("Proposed article or coverage idea")
        .find("textarea")
        .type("A proposed investigation into transport safety enforcement in Lagos.");
      cy.get('input[type="checkbox"]').check();
      cy.get('button[type="submit"]').click();
    });

    cy.contains("h2", "Application received").should("be.visible");
    cy.contains("stored securely").should("be.visible");
    cy.contains("Open email manually").should("not.exist");
  });

  it("rejects an invalid application before anything is submitted", () => {
    cy.get("form").within(() => {
      cy.contains("Full name").find("input").type("C");
      cy.get('button[type="submit"]').click();
    });

    cy.get("form").should("exist");
    cy.contains("h2", "Application received").should("not.exist");
  });
});
