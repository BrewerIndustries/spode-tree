import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Hub from "@/components/Hub";
import Inventory from "@/components/Inventory";
import { areaByPath, areaStyle, childrenOf } from "@/lib/areas";
import { areaStats, listItems } from "@/lib/db";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const area = areaByPath("/" + (await params).slug.join("/"));
  return { title: area ? `${area.name} · Collections` : "Collections" };
}

export default async function AreaPage({ params }: Props) {
  const area = areaByPath("/" + (await params).slug.join("/"));
  if (!area) notFound();
  return (
    <div data-area style={areaStyle(area) as React.CSSProperties}>
      {area.kind === "group" ? (
        <Hub group={area.key} areaKeys={childrenOf(area.key).map((a) => a.key)} stats={areaStats()} />
      ) : (
        <Inventory areaKey={area.key} initial={listItems(area.key)} />
      )}
    </div>
  );
}
