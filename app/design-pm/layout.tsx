import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "设计 PM · 湘江 2035",
  description: "按问题选择研究方法，查看 AI 的分工、交接、评审与研究成果。",
  icons: { icon: "/design-pm-mark.svg" },
};

export default function DesignPMLayout({ children }: { children: React.ReactNode }) {
  return children;
}
