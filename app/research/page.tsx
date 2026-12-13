"use client";
import ToolTabs from "@/components/ToolTabs";
import TrendsTool from "@/components/tools/TrendsTool";
import ResearchTool from "@/components/tools/ResearchTool";

// Veille marché : tendances (ancienne page /trends) + analyses concurrence, avis, plagiat.
export default function ResearchHub() {
  return (
    <ToolTabs tabs={[
      { id: "trends", label: "Tendances", Component: TrendsTool },
      { id: "analysis", label: "Concurrence, avis & originalité", Component: ResearchTool },
    ]} />
  );
}
