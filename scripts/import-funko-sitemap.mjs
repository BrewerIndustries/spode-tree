#!/usr/bin/env node
// Add every Pop! on funko.com to src/data/catalogs/funko.json.
//
// The base catalog (scripts/build-funko.py) is the open 2021 hobbyDB dataset;
// funko.com's product sitemap lists ~12,700 Pop! product pages going back years,
// including everything since 2021. This reads the sitemap (one request), turns
// each /pop-<slug>/<id>.html into an entry, skips ones the base catalog already
// has, and appends the rest. Names come from the slug; the real name, fandom
// and photo are filled in by the server the first time an entry is shown
// (see src/lib/enrich.ts), so nothing here crawls product pages.
//
//   node scripts/import-funko-sitemap.mjs            # needs internet (funko.com)
//   node scripts/import-funko-sitemap.mjs sitemap.xml  # or a saved copy
//
// Ids are "funko-com-<product id>", stable across runs.

import { readFileSync, writeFileSync } from "fs";

const OUT = "src/data/catalogs/funko.json";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const xml = process.argv[2]
  ? readFileSync(process.argv[2], "utf8")
  : await (await fetch("https://funko.com/csitemap_product.xml", { headers: { "User-Agent": UA } })).text();

const urls = [...xml.matchAll(/<loc>(https:\/\/funko\.com\/(pop-[^/<]+)\/(\d+)\.html)<\/loc>/g)];
if (urls.length < 1000) throw new Error(`only ${urls.length} Pop! URLs in the sitemap; is it the right file?`);

const SKIP = /^pop-(pez|pins?|tees?|socks|sockets|keychain|funko-paris|trading-cards|box-of-fun)-|^pop-.*-(tee|t-shirt|pin|keychain|bundle|mystery-box)$/;

// Older product pages use internal slugs like "pop-tv-black-mirror---kelly" or
// "pop-movies-es--edward-w%2F-kirigami-wmt": line and show before the double
// dash, character after, and a retailer code at the end.
const RETAILER = /-(gw|wmt|gs|mt|trl|trlgw|rnbw|gwchasep|amz|tgt|bn|bam|ht|fye|exc|pindglt)$/;
const RETAILER_ANY = /-(gw|wmt|fl|trlgw|rnbw|gwchasep|pindglt-gs|pindglt)$/;
// Some slugs carry Mac Roman mojibake of accented letters ("h√©ctor").
const MOJIBAKE = { "√©": "e", "√®": "e", "√≠": "i", "√±": "n", "√°": "a", "√≥": "o", "√∂": "o", "√º": "u", "√†": "a" };
const FIXES = [[/\bR2 D2\b/g, "R2-D2"], [/\bC 3po\b/gi, "C-3PO"], [/\bBb 8\b/g, "BB-8"], [/\bK 2so\b/gi, "K-2SO"], [/\bT 800\b/g, "T-800"], [/\bT 1000\b/g, "T-1000"]];
const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

// Product lines named at the front of the slug → Release facet.
const LINES = [
  [/^pop-rides-super-deluxe-/, "Rides Super Deluxe"], [/^pop-rides-deluxe-/, "Rides Deluxe"], [/^pop-rides-/, "Rides"],
  [/^pop-deluxe-moment-|^pop-moments?-deluxe-/, "Moment Deluxe"], [/^pop-moments?-/, "Moment"], [/^pop-deluxe-/, "Deluxe"],
  [/^pop-town-/, "Town"], [/^pop-albums?-/, "Albums"], [/^pop-art-covers?-/, "Art Covers"],
  [/^pop-comic-covers?-/, "Comic Covers"], [/^pop-magazine-covers?-/, "Magazine Covers"], [/^pop-movie-posters?-/, "Movie Posters"],
  [/^pop-vhs-covers?-/, "VHS Covers"], [/^pop-game-covers?-/, "Game Covers"], [/^pop-super-|^pop-6-/, "Super 6\""],
  [/^pop-jumbo-|^pop-10-/, "Jumbo 10\""], [/^pop-plus-/, "Pop! Plus"], [/^pop-die-cast-/, "Die-Cast"],
  [/^pop-artist-series-/, "Artist Series"], [/^pop-.*-2-pack$|^pop-2-pack-/, "2-Pack"], [/^pop-.*-3-pack$|^pop-3-pack-/, "3-Pack"],
  [/^pop-.*-4-pack$|^pop-4-pack-/, "4-Pack"], [/^pop-and-buddy-|^pop-buddy-|-and-buddy-/, "Pop! & Buddy"],
];

// Fandom words that often lead a slug → Series facet (matches the base catalog's names).
const SERIES = [
  ["star-wars", "Star Wars"], ["marvel", "Marvel"], ["heroes-dc", "Heroes"], ["heroes", "Heroes"], ["dc", "Heroes"],
  ["disney", "Disney"], ["pixar", "Disney"], ["games", "Games"], ["animation", "Animation"], ["anime", "Animation"],
  ["tv", "Television"], ["television", "Television"], ["movies", "Movies"], ["rocks", "Rocks"], ["ad-icons", "Ad Icons"],
  ["harry-potter", "Harry Potter"], ["wwe", "WWE"], ["nba", "Basketball"], ["basketball", "Basketball"],
  ["nfl", "Football"], ["football", "Football"], ["mlb", "MLB"], ["nhl", "Hockey"], ["hockey", "Hockey"],
  ["8-bit", "8-Bit"], ["icons", "Icons"], ["sports", "Sports"], ["hello-kitty", "Sanrio"], ["sanrio", "Sanrio"],
  ["pokemon", "Games"], ["freddy-funko", "Funko"], ["retro-toys", "Retro Toys"], ["books", "Books"], ["holidays", "Holidays"],
];

const SMALL = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "vs", "with", "w"]);
const UPPER = new Set(["dc", "tv", "nfl", "nba", "nhl", "mlb", "wwe", "gitd", "ii", "iii", "iv", "vi", "ufc", "aew", "mha", "dbz", "bts", "kiss", "ac", "dc", "nycc", "sdcc", "eccc", "r2-d2", "c-3po", "bb-8", "k-2so", "us", "usa", "uk"]);

function titleCase(words) {
  return words
    .map((w, i) => {
      if (UPPER.has(w)) return w.toUpperCase();
      if (i > 0 && SMALL.has(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ")
    .replace(/\bGitd\b/i, "GITD");
}

const norm = (s) => s.toLowerCase().replace(/^pop!?\s*/, "").replace(/[^a-z0-9]+/g, "");

const base = JSON.parse(readFileSync(OUT, "utf8")).filter((e) => !e.id.startsWith("funko-com-"));
const known = new Set(base.map((e) => norm(e.name)));
const added = [];
const seen = new Set();

for (const [, url, slug, pid] of urls) {
  if (SKIP.test(slug) || seen.has(pid)) continue;
  seen.add(pid);
  let rest = decode(slug).replace(/√./g, (m) => MOJIBAKE[m] ?? "");
  rest = rest.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\//g, "-").replace(/[^a-z0-9.\-]+/g, "");
  for (let i = 0; i < 2 && RETAILER_ANY.test(rest); i++) rest = rest.replace(RETAILER_ANY, "");
  rest = rest.replace(/-w$/, "");
  let show = "";
  const dd = rest.match(/^(pop-.*?)-{2,}(.+)$/);
  if (dd) {
    show = dd[1];
    rest = "pop-" + dd[2];
    for (let i = 0; i < 3 && RETAILER.test(rest); i++) rest = rest.replace(RETAILER, "");
    rest = rest.replace(/-w$/, "");
  }
  const lineSrc = show || rest;
  let line = "Standard";
  for (const [re, name] of LINES) {
    if (re.test(lineSrc)) {
      line = name;
      if (!show) rest = rest.replace(re, "pop-");
      break;
    }
  }
  rest = rest.replace(/^pop-/, "").replace(/-(2|3|4)-pack$/, "");
  let series = "Other";
  const seriesSrc = show ? show.replace(/^pop-/, "") + "-" : rest;
  for (const [key, name] of SERIES) {
    if (seriesSrc.startsWith(key + "-")) {
      series = name;
      if (!show) rest = rest.slice(key.length + 1);
      break;
    }
  }
  let name = titleCase(rest.split("-").filter(Boolean));
  for (const [re, to] of FIXES) name = name.replace(re, to);
  if (!name || known.has(norm(name))) continue;
  known.add(norm(name));
  added.push({
    id: `funko-com-${pid}`,
    name,
    collection: series,
    type: line,
    source_url: url,
    notes: "funko.com",
  });
}

const out = [...base, ...added].sort((a, b) => a.collection.localeCompare(b.collection) || a.name.localeCompare(b.name));
writeFileSync(OUT, JSON.stringify(out) + "\n");
console.log(`${urls.length} Pop! URLs in sitemap → ${added.length} new entries; catalog now ${out.length}`);
