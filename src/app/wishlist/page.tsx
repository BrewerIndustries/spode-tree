import Wishlist from "@/components/Wishlist";
import { listTracked } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata = { title: "Wishlist · Collections" };

export default function WishlistPage() {
  return <Wishlist initial={listTracked().filter((i) => i.wish && !i.owned)} />;
}
