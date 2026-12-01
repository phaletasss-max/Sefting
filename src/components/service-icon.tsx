const paths: Record<string, string> = {
  "mecanica-general":
    "M14 6a5 5 0 0 0-6-3l3 3-2 2-3-3a5 5 0 0 0 5 7l6 6a2 2 0 1 0 3-3l-6-6a5 5 0 0 0 0-3Z",
  "conversion-a-glp":
    "M9 4h6m-4 0v3m2-3v3M8 7h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm3 5h2m-3 4h4",
  "planchado-y-pintura": "M4 5h15v5H4zm6 5v3h4v2m-2 0h4v6h-4z",
  torneria:
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-3v1m0 12v1m-7-7h1m12 0h1",
  repuestos: "M3 7l9-4 9 4v10l-9 4-9-4zm0 0 9 4 9-4m-9 4v10M7.5 5l9 4",
  grua: "M2 17h3m4 0h6m4 0h3v-5l-4-4h-3v9M3 17v-5h12M3 12l6-7h5m0 0v5m0 0h-3M7 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm10 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  down: "M12 5v14m-6-6 6 6 6-6",
};
export function ServiceIcon({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  return (
    <svg
      className={className}
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name] ?? paths.repuestos} />
    </svg>
  );
}
