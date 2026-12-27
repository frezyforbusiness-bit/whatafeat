import assert from "node:assert/strict";
import { profileAboutSchema, profileMusicSchema, saveProfileDraftSchema, parseOrThrow } from "../server/validation.ts";
import { uploadNeedsOnboarding } from "../lib/blob-ownership.ts";
import { PROFILE_GENRES } from "../lib/profile-constants.ts";
import { ALL_GENRES, GENRE_FILTERS, listedGenre, matchesGenre } from "../lib/genres.ts";
import { GENERIC_ERROR, UserError, toActionResult, unwrapAction } from "../lib/user-error.ts";

// Saving one profile section must not touch the links of another.
const about = parseOrThrow(saveProfileDraftSchema, parseOrThrow(profileAboutSchema, { bio: "x" }));
assert.deepEqual(about, { bio: "x" });
const cleared = parseOrThrow(profileMusicSchema, { spotifyUrl: "", youtubeUrl: " youtube.com/a " });
assert.deepEqual(cleared, { spotifyUrl: "", youtubeUrl: "youtube.com/a" });
assert.throws(() => parseOrThrow(profileMusicSchema, { spotifyUrl: "not a link" }), /valid link/);
console.log("PASS Partial profile saves keep existing links");

// Expected failures stay readable, unexpected ones stay private but reported.
const reported = [];
const wrap = (fn) => unwrapAction(toActionResult(fn, (e) => reported.push(e.message)));
assert.equal(await wrap(async (n) => n + 1)(1), 2);
await assert.rejects(wrap(async () => { throw new UserError("that username is taken."); })(), /username is taken/);
assert.equal(reported.length, 0);
await assert.rejects(wrap(async () => { throw new Error("select secret from users"); })(), { message: GENERIC_ERROR });
assert.deepEqual(reported, ["select secret from users"]);
assert.throws(() => parseOrThrow(profileMusicSchema, { spotifyUrl: "not a link" }), UserError);
console.log("PASS Action failures travel as readable results");

assert.equal(uploadNeedsOnboarding("demo"), false);
assert.equal(uploadNeedsOnboarding("artwork"), false);
assert.equal(uploadNeedsOnboarding("delivery"), true);
console.log("PASS Demo upload is allowed during onboarding");

for (const g of PROFILE_GENRES) {
  assert.ok(GENRE_FILTERS.includes(g));
  assert.ok(matchesGenre(g, ["other", g]));
}
assert.ok(matchesGenre("r&b", ["Alternative R&B"]));
assert.ok(matchesGenre("hip-hop", ["Rap"]));
assert.ok(!matchesGenre("trap", ["drill"]));
assert.ok(matchesGenre(ALL_GENRES, []));
assert.equal(listedGenre("Trap", ALL_GENRES), "trap");
assert.equal(listedGenre("", ALL_GENRES), ALL_GENRES);
console.log("PASS Genre filters match profile genres");
