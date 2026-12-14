"use client";

import type { ReactNode } from "react";
import { OpsShell } from "@/components/ops/shell";
import { RequireRole } from "@/components/ui";
import "../dashboard.css";

export default function OpsLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={["PLATFORM"]}>
      <OpsShell>{children}</OpsShell>
    </RequireRole>
  );
}
