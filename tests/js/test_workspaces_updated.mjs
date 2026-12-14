import { relativeUpdated, sortByUpdated } from "../../app.js";
import assert from "node:assert";

const NOW = Date.parse("2026-12-13T00:00:00Z");

// relativeUpdated: compact buckets from an ISO timestamp.
assert.equal(relativeUpdated("2026-12-13T00:00:00Z", NOW), "today");
assert.equal(relativeUpdated("2026-12-12T00:00:00Z", NOW), "1d ago");
assert.equal(relativeUpdated("2026-12-09T00:00:00Z", NOW), "4d ago");
assert.equal(relativeUpdated("2026-12-01T00:00:00Z", NOW), "1w ago");
assert.equal(relativeUpdated("2026-10-20T00:00:00Z", NOW), "1mo ago");
assert.equal(relativeUpdated("2024-12-13T00:00:00Z", NOW), "2y ago");
// A future or same-instant time reads "today", not a negative bucket.
assert.equal(relativeUpdated("2027-01-01T00:00:00Z", NOW), "today");
// Missing / unparseable → empty string (row shows no label).
assert.equal(relativeUpdated("", NOW), "");
assert.equal(relativeUpdated(undefined, NOW), "");
assert.equal(relativeUpdated("not-a-date", NOW), "");

// sortByUpdated: most recent first; entries without `updated` sort last, keeping
// their incoming order; input is not mutated.
const input = [
  { slug: "old", updated: "2026-01-01T00:00:00Z" },
  { slug: "none-a" },
  { slug: "new", updated: "2026-12-10T00:00:00Z" },
  { slug: "none-b", updated: "bogus" },
  { slug: "mid", updated: "2026-06-01T00:00:00Z" },
];
const out = sortByUpdated(input);
assert.deepEqual(out.map(w => w.slug), ["new", "mid", "old", "none-a", "none-b"]);
assert.equal(input[0].slug, "old", "original array order is unchanged");
assert.deepEqual(sortByUpdated([]), [], "empty is safe");
assert.deepEqual(sortByUpdated(null), [], "null is safe");

console.log("ok");
