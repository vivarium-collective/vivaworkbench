import { workspaceAvatarHtml } from "../../app.js";
import assert from "node:assert";

// With an avatar URL: renders an <img> inside the avatar span, carrying the src.
const withAv = workspaceAvatarHtml({ name: "Viva Genesis", slug: "viva-genesis",
  avatar: "/assets/avatars/viva-genesis.svg" });
assert.ok(/class="ws-avatar/.test(withAv), "has avatar span");
assert.ok(/<img[^>]+src="\/assets\/avatars\/viva-genesis\.svg"/.test(withAv), "has img with src");
assert.ok(/loading="lazy"/.test(withAv), "img is lazy");

// Without an avatar: monogram fallback — initials from the name + a name-derived hue,
// no <img>. "Viva Genesis" -> "VG".
const noAv = workspaceAvatarHtml({ name: "Viva Genesis", slug: "viva-genesis" });
assert.ok(!/<img/.test(noAv), "no img when no avatar");
assert.ok(/ws-avatar-mono/.test(noAv), "mono class present");
assert.ok(/>VG</.test(noAv), "initials VG");
assert.ok(/hsl\(\d+/.test(noAv), "has a derived hue");

// Initials split on separators: "CRM-FBA" -> "CF"; single token uses first char.
assert.ok(/>CF</.test(workspaceAvatarHtml({ name: "CRM-FBA", slug: "CRM-FBA" })), "CRM-FBA -> CF");
assert.ok(/>S</.test(workspaceAvatarHtml({ name: "Smoldyn", slug: "viva-smoldyn" })), "Smoldyn -> S");

// Escapes a hostile avatar URL and name (no raw quote/bracket injection).
const hostile = workspaceAvatarHtml({ name: 'A"><b>', slug: "x",
  avatar: '"><script>alert(1)</script>' });
assert.ok(!/<script>/.test(hostile), "avatar src escaped");
assert.ok(!/<b>/.test(hostile), "name escaped");

console.log("ok");
