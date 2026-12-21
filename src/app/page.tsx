import Hub from "@/components/Hub";
import { areaStats } from "@/lib/db";
import { topAreas } from "@/lib/areas";

export const dynamic = "force-dynamic";

export default function Home() {
  return <Hub areaKeys={topAreas().map((a) => a.key)} stats={areaStats()} />;
}
