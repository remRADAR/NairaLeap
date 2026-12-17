const endpoints = process.argv.slice(2);

if (endpoints.length === 0) {
  console.error("Usage: node scripts/verify-public-editorial-feed.mjs <url> [url ...]");
  process.exit(2);
}

const cypressPattern = /cypress/gi;
const fixtureTitlePattern = /cypress-(?:publish|delete)-/gi;
const cacheBuster = Date.now();
let failed = false;

for (const endpoint of endpoints) {
  const url = new URL(endpoint);
  url.searchParams.set("post_deploy_verify", String(cacheBuster));

  try {
    const response = await fetch(url, {
      headers: {
        Accept: "text/html",
        "Cache-Control": "no-cache",
        "User-Agent": "NairaLeap-post-deploy-verifier/1.0",
      },
      signal: AbortSignal.timeout(30_000),
    });
    const payload = await response.text();
    const cypressMatches = payload.match(cypressPattern)?.length ?? 0;
    const fixtureTitleMatches = payload.match(fixtureTitlePattern)?.length ?? 0;

    console.log(
      JSON.stringify({
        endpoint,
        status: response.status,
        bytes: Buffer.byteLength(payload),
        cypressMatches,
        fixtureTitleMatches,
      }),
    );

    if (!response.ok || cypressMatches > 0 || fixtureTitleMatches > 0) failed = true;
  } catch (error) {
    console.error(`Failed to fetch ${endpoint}: ${error instanceof Error ? error.message : error}`);
    failed = true;
  }
}

if (failed) {
  console.error(
    "Public editorial feed verification failed: Cypress content was found or an endpoint was unavailable.",
  );
  process.exit(1);
}

console.log("Public editorial feed verification passed: no Cypress content found.");
