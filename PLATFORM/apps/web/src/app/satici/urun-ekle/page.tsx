import { Suspense } from "react";
import { AddProducts } from "@/components/add-products";

export default function AddProductsPage() {
  return (
    <Suspense>
      <AddProducts />
    </Suspense>
  );
}
