"use client";
import ToolTabs from "@/components/ToolTabs";
import MarketingTexts from "@/components/tools/MarketingTexts";
import CalendarTool from "@/components/tools/CalendarTool";
import LandingTool from "@/components/tools/LandingTool";
import HooksTool from "@/components/tools/HooksTool";
import FunnelTool from "@/components/tools/FunnelTool";
import BundleTool from "@/components/tools/BundleTool";

// Un seul hub pour tous les textes de promotion (anciennes pages /calendar, /landing, /hooks, /funnel, /bundle).
export default function MarketingHub() {
  return (
    <ToolTabs tabs={[
      { id: "texts", label: "Posts, emails & SEO", Component: MarketingTexts },
      { id: "calendar", label: "Calendrier promo", Component: CalendarTool },
      { id: "landing", label: "Page de vente", Component: LandingTool },
      { id: "hooks", label: "Accroches virales", Component: HooksTool },
      { id: "funnel", label: "Tunnel de vente", Component: FunnelTool },
      { id: "bundle", label: "Coffret (bundle)", Component: BundleTool },
    ]} />
  );
}
