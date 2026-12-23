import assert from "node:assert/strict";
import {
  draftModuleValidation,
  DraftingNotConfiguredError,
  draftingUnavailableReason,
} from "../artifacts/api-server/src/lib/module-validation-draft.ts";
import { responseValueColumnName, responseValueTableName } from "../artifacts/api-server/src/lib/mysql-response-values.ts";
import { moduleKeyForFlow } from "../artifacts/api-server/src/lib/mysql-module-response-tables.ts";
import {
  DraftSchemeModuleValidationBody,
  DraftSchemeModuleValidationResponse,
} from "../lib/api-zod/src/generated/api.ts";

const scheme = {
  code: "DEMO",
  fields: [{
    id: "amount",
    key: "sanction_amount",
    label: "Sanction amount",
    type: "Currency",
    flow: "New CG",
    sourceColumn: "SANCTION_AMOUNT",
  }],
  mlis: [{ id: "PRIVATE-MLI-ROW" }],
  submissions: [{ cgpan: "CGPAN-PRIVATE-ROW", values: { sanction_amount: 999999 } }],
};
const moduleId = "scheme-workflow-new-cg";
const moduleKey = moduleKeyForFlow("New CG");
const tableName = responseValueTableName(scheme.code, moduleKey);
const amountColumn = responseValueColumnName(scheme.code, moduleKey, "sanction_amount", "Currency");

function mockClient(replies) {
  const requests = [];
  const client = {
    chat: {
      completions: {
        create: async (request) => {
          requests.push(request);
          const reply = replies.shift();
          if (!reply) throw new Error("No mocked model reply remains.");
          return { choices: [{ message: { content: JSON.stringify(reply) } }] };
        },
      },
    },
  };
  return { client, requests };
}

function drafted(queryText, extra = {}) {
  return {
    status: "drafted",
    ruleName: "Positive sanction amount",
    queryText,
    failureMessage: "Enter a sanction amount greater than zero.",
    explanation: "Blocks this submission when its sanction amount is zero or less.",
    assumptions: ["A zero amount is not valid."],
    missingDetails: [],
    ...extra,
  };
}

const safeQuery = `SELECT 1 FROM \`${tableName}\` AS current_response
  WHERE current_response.id = p_stage_id
    AND current_response.\`${amountColumn}\` <= 0`;

const firstMock = mockClient([drafted(safeQuery)]);
const parsedRequest = DraftSchemeModuleValidationBody.parse({
  scheme,
  moduleId,
  businessRule: "Reject a submission if the sanction amount is zero or less.",
});
assert.equal("submissions" in parsedRequest.scheme, false, "request parsing must discard any injected response records");
assert.equal("mlis" in parsedRequest.scheme, false, "request parsing must discard MLI records");
assert.equal("id" in parsedRequest.scheme.fields[0], false, "only field metadata may reach the drafting context");
const result = await draftModuleValidation(
  parsedRequest.scheme,
  moduleId,
  parsedRequest.businessRule,
  firstMock.client,
);
DraftSchemeModuleValidationResponse.parse(result);
assert.equal(result.status, "drafted");
assert.equal(result.assumptions[0], "A zero amount is not valid.");
assert.deepEqual(result.missingDetails, []);
assert.match(result.queryText, new RegExp(tableName));
assert.equal(firstMock.requests.length, 1);
assert.equal(firstMock.requests[0].model, "gpt-6.1-sol");
assert.equal(firstMock.requests[0].max_completion_tokens, 8192);
assert.equal(firstMock.requests[0].response_format.type, "json_object");
const modelInput = firstMock.requests[0].messages[1].content;
assert.ok(modelInput.includes("sanction_amount"));
assert.ok(!modelInput.includes("PRIVATE-MLI-ROW"), "MLI records must not be sent to the model");
assert.ok(!modelInput.includes("CGPAN-PRIVATE-ROW"), "submission records must not be sent to the model");
assert.ok(!modelInput.includes("999999"), "submission values must not be sent to the model");

const clarificationMock = mockClient([{
  status: "needs_clarification",
  explanation: "The rule does not identify which earlier module to compare.",
  assumptions: [],
  missingDetails: ["Name the earlier module and matching field."],
}]);
const clarification = await draftModuleValidation(scheme, moduleId, "Compare with the earlier response.", clarificationMock.client);
DraftSchemeModuleValidationResponse.parse(clarification);
assert.equal(clarification.status, "needs_clarification");
assert.deepEqual(clarification.missingDetails, ["Name the earlier module and matching field."]);

const wrongTable = "SELECT 1 FROM scheme_responses current_response WHERE current_response.id = p_stage_id";
const retryMock = mockClient([
  drafted(wrongTable),
  drafted(safeQuery, { assumptions: [], missingDetails: [] }),
]);
const retried = await draftModuleValidation(scheme, moduleId, "Reject a non-positive sanction amount.", retryMock.client);
assert.equal(retried.status, "drafted", "an unsafe draft must not be accepted");
assert.equal(retryMock.requests.length, 2, "the model gets one correction attempt");
assert.ok(
  retryMock.requests[1].messages.at(-1).content.includes("selected module's typed values table"),
  "the retry explains why the first draft was rejected",
);

const unsafeMock = mockClient([drafted(wrongTable), drafted(wrongTable)]);
await assert.rejects(
  draftModuleValidation(scheme, moduleId, "Reject a non-positive sanction amount.", unsafeMock.client),
  /could not produce a safe query/,
);

const envKeys = ["AI_INTEGRATIONS_OPENAI_API_KEY", "AI_INTEGRATIONS_OPENAI_BASE_URL", "OPENAI_API_KEY"];
const savedEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
const savedNodeEnv = process.env["NODE_ENV"];
const savedPreviewDomain = process.env["REPLIT_DEV_DOMAIN"];
for (const key of envKeys) delete process.env[key];
process.env["NODE_ENV"] = "development";
process.env["REPLIT_DEV_DOMAIN"] = "preview.example.replit.dev";
await assert.rejects(
  draftModuleValidation(scheme, moduleId, "Reject a non-positive sanction amount."),
  (error) => error instanceof DraftingNotConfiguredError && /manual sql authoring and validation remain available/i.test(error.message),
);
assert.equal(draftingUnavailableReason("http://localhost:5173"), null);
assert.equal(draftingUnavailableReason("https://preview.example.replit.dev"), null);
assert.match(draftingUnavailableReason("https://example.com"), /configurator/i);
process.env["NODE_ENV"] = "production";
assert.match(draftingUnavailableReason("https://preview.example.replit.dev"), /published app/i);
for (const [key, value] of Object.entries(savedEnv)) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}
if (savedNodeEnv === undefined) delete process.env["NODE_ENV"];
else process.env["NODE_ENV"] = savedNodeEnv;
if (savedPreviewDomain === undefined) delete process.env["REPLIT_DEV_DOMAIN"];
else process.env["REPLIT_DEV_DOMAIN"] = savedPreviewDomain;

console.info("Module validation drafting regression passed: safe query gating, clarification details, metadata-only prompts, and unavailable-provider behavior.");
