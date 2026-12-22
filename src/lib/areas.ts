// The collections the app tracks. A "catalog" area ships a list of everything
// that exists (src/data/catalogs/<key>.json) to tick off; a "search" area has no
// catalog and is filled by searching the web / asking the assistant. A "group"
// only holds other areas (Bourbon → Buffalo Trace, Penelope, other bottles).

export type AreaKind = "catalog" | "search" | "group";

export type Area = {
  key: string;
  name: string;
  short: string; // breadcrumb / tile label
  kind: AreaKind;
  parent?: string;
  path: string;
  blurb: string;
  // Labels for the two facets every item has (Item.collection / Item.type).
  groupLabel: string; // "Sub-line", "Series", "Brand"
  typeLabel: string;
  unit: [string, string]; // "piece"/"pieces", "Pop"/"Pops", "bottle"/"bottles"
  emoji: string; // placeholder when an item has no photo
  brand: string; // header color
  brandDark: string;
  accent: string;
  eyebrow: string;
  // Catalog items with no photo get one by image search on first view.
  autoImage?: boolean;
  // Words added to image/assistant searches so results stay on topic.
  searchHint: string;
};

export const AREAS: Area[] = [
  {
    key: "spode",
    name: "Spode Christmas Tree",
    short: "Spode",
    kind: "catalog",
    path: "/spode",
    blurb: "Every piece of Harold Holdway's 1938 pattern and its sub-lines.",
    groupLabel: "Sub-line",
    typeLabel: "Item type",
    unit: ["piece", "pieces"],
    emoji: "🎄",
    brand: "#1f4d33",
    brandDark: "#0f2419",
    accent: "#b3302b",
    eyebrow: "Spode · since 1938",
    searchHint: "Spode Christmas Tree",
  },
  {
    key: "funko",
    name: "Funko Pop!",
    short: "Funko",
    kind: "catalog",
    path: "/funko",
    blurb: "Pop! vinyl figures by series, with exclusives and chases.",
    groupLabel: "Series",
    typeLabel: "Release",
    unit: ["Pop", "Pops"],
    emoji: "🧸",
    brand: "#1c3f8f",
    brandDark: "#0e1f47",
    accent: "#e2382f",
    eyebrow: "Funko · Pop! Vinyl",
    searchHint: "Funko Pop",
  },
  {
    key: "bourbon",
    name: "Bourbon",
    short: "Bourbon",
    kind: "group",
    path: "/bourbon",
    blurb: "Buffalo Trace Distillery, Penelope, and every other bottle on the shelf.",
    groupLabel: "Brand",
    typeLabel: "Style",
    unit: ["bottle", "bottles"],
    emoji: "🥃",
    brand: "#6b3b16",
    brandDark: "#2e1909",
    accent: "#c98a2b",
    eyebrow: "Whiskey shelf",
    searchHint: "bourbon whiskey bottle",
  },
  {
    key: "buffalo-trace",
    name: "Buffalo Trace Distillery",
    short: "Buffalo Trace",
    kind: "catalog",
    parent: "bourbon",
    path: "/bourbon/buffalo-trace",
    blurb: "Weller, Pappy, Eagle Rare, Blanton's, E.H. Taylor, Stagg, BTAC and the rest.",
    groupLabel: "Brand",
    typeLabel: "Style",
    unit: ["bottle", "bottles"],
    emoji: "🥃",
    brand: "#5a2e12",
    brandDark: "#2a1508",
    accent: "#c98a2b",
    eyebrow: "Frankfort, Kentucky",
    autoImage: true,
    searchHint: "bourbon bottle",
  },
  {
    key: "penelope",
    name: "Penelope Whiskey & Bourbon",
    short: "Penelope",
    kind: "catalog",
    parent: "bourbon",
    path: "/bourbon/penelope",
    blurb: "Core, Cooper Series, Estate Collection and limited releases.",
    groupLabel: "Series",
    typeLabel: "Style",
    unit: ["bottle", "bottles"],
    emoji: "🥃",
    brand: "#23413f",
    brandDark: "#11201f",
    accent: "#c98a2b",
    eyebrow: "Penelope Bourbon",
    autoImage: true,
    searchHint: "Penelope bourbon bottle",
  },
  {
    key: "bourbon-other",
    name: "Other bourbon",
    short: "Other bottles",
    kind: "search",
    parent: "bourbon",
    path: "/bourbon/other",
    blurb: "Any other bottle: search for it and add it.",
    groupLabel: "Distillery",
    typeLabel: "Style",
    unit: ["bottle", "bottles"],
    emoji: "🥃",
    brand: "#4a3a2a",
    brandDark: "#211a12",
    accent: "#c98a2b",
    eyebrow: "Whiskey shelf",
    searchHint: "bourbon bottle",
  },
];

const BY_KEY = new Map(AREAS.map((a) => [a.key, a]));
const BY_PATH = new Map(AREAS.map((a) => [a.path, a]));

export const areaByKey = (key: string) => BY_KEY.get(key);
export const areaByPath = (path: string) => BY_PATH.get(path);
export const childrenOf = (key: string) => AREAS.filter((a) => a.parent === key);
export const topAreas = () => AREAS.filter((a) => !a.parent);
// Areas that hold items (not groups).
export const itemAreas = () => AREAS.filter((a) => a.kind !== "group");

export function trail(area: Area): Area[] {
  const out = [area];
  let p = area.parent ? BY_KEY.get(area.parent) : undefined;
  while (p) {
    out.unshift(p);
    p = p.parent ? BY_KEY.get(p.parent) : undefined;
  }
  return out;
}

// Inline CSS variables that re-theme the shared shell for one area.
export function areaStyle(area: Area): Record<string, string> {
  return { "--brand-l": area.brand, "--brand-d": area.brandDark, "--accent-l": area.accent };
}
