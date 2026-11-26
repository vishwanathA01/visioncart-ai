import { Activity, Boxes, Code, Heart, History, LayoutDashboard, Palette, Radio, ScanSearch, ScrollText, Server, Settings, Users } from "lucide-react";

export const NAV = [
  { group: "Workspace", items: [
    { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
    { to: "/live", label: "Live scan", icon: Radio },
    { to: "/scan", label: "Upload & scan", icon: ScanSearch },
    { to: "/history", label: "Scan history", icon: History },
  ] },
  { group: "Catalogue", items: [
    { to: "/catalog", label: "Products", icon: Boxes },
    { to: "/discover", label: "Visual discovery", icon: Palette },
    { to: "/saved", label: "Saved", icon: Heart },
  ] },
  { group: "Developers", items: [{ to: "/developer", label: "API & keys", icon: Code }] },
  { group: "Admin", roles: ["admin"], items: [
    { to: "/admin", label: "Analytics", icon: Activity, end: true },
    { to: "/admin/users", label: "Users", icon: Users },
    { to: "/admin/audit", label: "Audit log", icon: ScrollText },
    { to: "/admin/system", label: "System", icon: Server },
  ] },
  { group: "Account", items: [{ to: "/settings", label: "Settings", icon: Settings }] },
];

export function navFor(user) {
  return NAV.filter((g) => !g.roles || g.roles.includes(user?.role));
}

export function titleFor(pathname) {
  for (const g of NAV) for (const item of g.items) if (item.end ? pathname === item.to : pathname.startsWith(item.to) && item.to !== "/") return item.label;
  return pathname === "/" ? "Overview" : "VisionCart";
}
