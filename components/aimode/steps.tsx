// AI Mod · ajanın attığı adımlar (çalışıyor / bitti / hata)
export type StepState = { id: string; label: string; status: "run" | "ok" | "err"; detail?: string };

export function StepList({ steps }: { steps: StepState[] }) {
  if (!steps.length) return null;
  return (
    <ol className="space-y-1.5 border-l-2 border-orange-200 pl-4">
      {steps.map((s) => (
        <li key={s.id} className="text-base">
          <span className="mr-2 inline-block w-4 text-center">
            {s.status === "run" ? (
              <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-orange-500" />
            ) : s.status === "ok" ? (
              <span className="text-emerald-600">✓</span>
            ) : (
              <span className="text-red-600">✗</span>
            )}
          </span>
          <span className={s.status === "run" ? "text-neutral-900" : "text-neutral-700"}>{s.label}</span>
          {s.detail && <span className="ml-2 text-sm text-neutral-500">{s.detail}</span>}
        </li>
      ))}
    </ol>
  );
}
