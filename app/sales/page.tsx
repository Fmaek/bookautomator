"use client";
import ToolTabs from "@/components/ToolTabs";
import SalesTool from "@/components/tools/SalesTool";
import ForecastTool from "@/components/tools/ForecastTool";

// Argent : ventes réelles saisies + objectifs (ex-/stats) et estimations IA (ex-/forecast).
export default function SalesHub() {
  return (
    <ToolTabs tabs={[
      { id: "sales", label: "Ventes & objectifs", Component: SalesTool },
      { id: "forecast", label: "Prix, prévisions & pubs", Component: ForecastTool },
    ]} />
  );
}
