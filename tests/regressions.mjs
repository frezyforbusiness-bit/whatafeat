import assert from "node:assert/strict";
import { profileAboutSchema, profileMusicSchema, saveProfileDraftSchema, parseOrThrow } from "../server/validation.ts";
import { assertUpload, maxParts, uploadNeedsOnboarding, uploadPath } from "../lib/upload-rules.ts";
import { PROFILE_GENRES } from "../lib/profile-constants.ts";
import { ALL_GENRES, GENRE_FILTERS, listedGenre, matchesGenre } from "../lib/genres.ts";
import { storageConfig } from "../lib/storage-config.ts";
import { featSteps, nextStep } from "../lib/next-step.ts";
import { hashSeed, initials } from "../lib/artwork-seed.ts";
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

assert.equal(initials("sora"), "S");
assert.equal(initials(" Lil  Nova Jr "), "LN");
assert.equal(initials("ecco.wav"), "EW");
assert.equal(initials(""), "");
assert.equal(hashSeed("sora"), hashSeed("sora"));
assert.notEqual(hashSeed("ada"), hashSeed("bo"));
console.log("PASS Generated covers are stable per name");

{
  const names = { a: "Ada", b: "Bo" };
  const feat = (over) => ({
    participants: ["a", "b"], payer: "a", status: "Active", agreement: { mode: "Paid" },
    contributions: [{ performer: "b", recipient: "a", status: "Pending" }], ...over,
  });
  const turn = (c, who) => nextStep(c, who, (id) => names[id]);
  const unpaid = feat({ status: "Awaiting payment" });
  assert.equal(turn(unpaid, "a").label, "pay to start");
  assert.equal(turn(unpaid, "b").mine, false);
  assert.equal(turn(feat(), "b").label, "send your verse");
  assert.equal(turn(feat(), "a").label, "waiting for Bo");
  const sent = feat({ contributions: [{ performer: "b", recipient: "a", status: "Delivered" }] });
  assert.equal(turn(sent, "a").label, "listen and accept");
  assert.equal(turn(sent, "b").mine, false);
  assert.equal(turn(feat({ cancelBy: "a" }), "b").label, "answer the cancellation");
  assert.equal(turn(feat({ status: "Completed" }), "a").mine, false);
  assert.deepEqual(featSteps(unpaid).map((x) => x.done), [true, false, false, false]);
  assert.equal(featSteps(feat({ agreement: { mode: "Trade" } })).length, 3);
}
console.log("PASS Every feat state tells each artist whose turn it is");

{
  const wav = { name: "a.wav", type: "audio/wav", size: 10 };
  assertUpload("demo", wav);
  assertUpload("delivery", { name: "stems.ZIP", type: "", size: 10 });
  assert.throws(() => assertUpload("demo", { ...wav, size: 101 * 1024 * 1024 }), /100 MB/);
  assert.throws(() => assertUpload("demo", { ...wav, size: NaN }), /empty/);
  assert.throws(() => assertUpload("artwork", wav), /JPEG/);
  assert.throws(() => assertUpload("delivery", { name: "x.exe", type: "application/x-msdownload", size: 10 }), /ZIP/);
  assert.equal(uploadPath("demo", "u1", "../../e vil.mp3", "id"), "demos/u1/id-.._.._e_vil.mp3");
  assert.equal(maxParts("delivery"), 63);
}
console.log("PASS Uploads are checked and stay in the owner's folder");

{
  const keys = { ACCESS_KEY_ID: "a", SECRET_ACCESS_KEY: "s" };
  assert.equal(storageConfig({ ...keys, BUCKET: "b", ENDPOINT: "https://s" }).bucket, "b");
  const aws = { AWS_ACCESS_KEY_ID: "a", AWS_SECRET_ACCESS_KEY: "s", AWS_S3_BUCKET_NAME: "b", AWS_ENDPOINT_URL: "https://s" };
  assert.deepEqual(storageConfig(aws), storageConfig({ ...keys, BUCKET: "b", ENDPOINT: "https://s" }));
  assert.equal(storageConfig({ BUCKET: "b" }), null);
}
console.log("PASS Bucket settings are read from both Railway naming styles");
