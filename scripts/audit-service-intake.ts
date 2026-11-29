import { REQUEST_BLUEPRINT_MAP } from "../src/features/request-blueprint-engine";
import { buildServiceRundown, getServiceQuestionSet } from "../src/features/service-intake";
import { SERVICE_CATALOG } from "../src/features/services/serviceCatalog";
import { getServiceRoleProfile } from "../src/features/services/serviceRoleCatalog";

const checks: Array<[string, boolean]> = [];

// Compared against the catalogs directly, never against the helper under test, so a
// regression in getRequiredFields/getMissingRequiredFields still fails this audit.
const sameLabels = (actual: string[], expected: string[]) => {
  const actualSet = new Set(actual);
  const expectedSet = new Set(expected);
  return (
    actualSet.size === expectedSet.size && [...expectedSet].every((label) => actualSet.has(label))
  );
};

for (const service of SERVICE_CATALOG) {
  const blueprint = REQUEST_BLUEPRINT_MAP[service.id];
  const roles = getServiceRoleProfile(service.id);
  const questions = getServiceQuestionSet(service.id);
  const questionIds = new Set(questions.map((question) => question.id));
  const blueprintLabels = blueprint.requiredFields.map((field) => field.label);
  const roleLabels = (role: "customer" | "seller") =>
    roles[role].fields.filter((field) => field.required).map((field) => field.label);

  checks.push([`${service.id}: blueprint exists`, Boolean(blueprint)]);
  checks.push([
    `${service.id}: question count matches blueprint and role questions`,
    questions.length ===
      blueprint.requiredFields.length +
        blueprint.optionalFields.length +
        roles.customer.fields.length,
  ]);
  checks.push([`${service.id}: question ids are unique`, questionIds.size === questions.length]);
  checks.push([
    `${service.id}: rundown reports every blueprint and customer role field`,
    sameLabels(buildServiceRundown(service.id, {}).missingRequiredFields, [
      ...blueprintLabels,
      ...roleLabels("customer"),
    ]),
  ]);
  checks.push([
    `${service.id}: seller rundown reports every blueprint and seller role field`,
    sameLabels(buildServiceRundown(service.id, {}, "seller").missingRequiredFields, [
      ...blueprintLabels,
      ...roleLabels("seller"),
    ]),
  ]);
  checks.push([
    `${service.id}: customer and seller required fields differ`,
    !sameLabels(
      buildServiceRundown(service.id, {}, "customer").missingRequiredFields,
      buildServiceRundown(service.id, {}, "seller").missingRequiredFields,
    ),
  ]);
}

const propertyTypeChoices = getServiceQuestionSet("property-listings").find(
  (question) => question.id === "propertyType",
);
const mortgagePropertyTypeChoices = getServiceQuestionSet("mortgage").find(
  (question) => question.id === "propertyType",
);

checks.push([
  "property-listings: residential property choice is present",
  propertyTypeChoices?.type === "single-choice" &&
    propertyTypeChoices.choices.some((choice) => choice.value === "residential"),
]);
checks.push([
  "mortgage: apartment choice is present",
  mortgagePropertyTypeChoices?.type === "single-choice" &&
    mortgagePropertyTypeChoices.choices.some((choice) => choice.value === "apartment"),
]);
checks.push([
  "property-listings: mortgage-only apartment choice is absent",
  propertyTypeChoices?.type === "single-choice" &&
    !propertyTypeChoices.choices.some((choice) => choice.value === "apartment"),
]);

for (const [label, passed] of checks) {
  console.log(`${passed ? "PASS" : "FAIL"} ${label}`);
}

if (checks.some(([, passed]) => !passed)) process.exit(1);
