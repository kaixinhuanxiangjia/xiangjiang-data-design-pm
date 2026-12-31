import { existsSync } from "node:fs";
import { join } from "node:path";
import { headers } from "next/headers";
import { localModel } from "@/src/design-pm/local";
import Workspace from "./Workspace";

export const metadata = {
  title: "湘江 2035 · 空间研究",
  icons: { icon: "/design-pm-mark.svg" },
};

export default async function Atlas({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const query = await searchParams;
  const single = (k: string) => typeof query[k] === "string" ? query[k].slice(0,480) : "";
  return <Workspace local={Boolean(localModel(await headers()))}
    hasMap={existsSync(join(process.cwd(),"public/atlas/index.html"))}
    initial={{ native:single("q"), ask:single("ask"), fromHome:single("research"),
      example:single("case"), view:single("view") }} />;
}
