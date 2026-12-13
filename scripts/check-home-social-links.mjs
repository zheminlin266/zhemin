import assert from "node:assert/strict";

// Run against a local or deployed site: node scripts/check-home-social-links.mjs [origin]
const origin = process.argv[2] ?? "http://127.0.0.1:3109";

for (const [path, alternateHref] of [
  ["/", "/cn"],
  ["/cn", "/"],
]) {
  const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200, `${path} must load`);
  const html = await response.text();
  const social = html.match(/<nav class="footer-social"[^>]*>(.*?)<\/nav>/s)?.[1];
  assert.ok(social, `${path} must contain the social links`);
  const links = [...social.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)];
  assert.deepEqual(links.map((match) => match[1]), [
    "https://x.com/zheminlin",
    "https://github.com/zheminlin266",
  ]);
  assert.deepEqual(links.map((match) => match[2]), ["X", "GitHub"]);
  for (const link of links) {
    assert.match(link[0], /target="_blank"/);
    assert.match(link[0], /rel="noreferrer me"/);
  }
  assert.doesNotMatch(social, /xiaohongshu|小红书|rednote/i);
  assert.doesNotMatch(social, /<svg\b/);
  const languageButton = html.match(/<a\b[^>]*class="control-button language-button"[^>]*>/)?.[0];
  assert.equal(languageButton?.match(/\bhref="([^"]+)"/)?.[1], alternateHref);
}

console.log("Both homepages list only X and GitHub in footer social links and keep reciprocal language links.");
