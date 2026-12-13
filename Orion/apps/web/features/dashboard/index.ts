/* Public API of the dashboard slice. Nothing outside this file may be imported
   from another slice — see docs/ARCHITECTURE.md. */

/* CRM dashboard */
export { AiAskPanel } from "./components/ai-ask-panel";
export { IntegrationsRow } from "./components/integrations-row";

/* Productivity widgets — retained for the workspace view */
export { WidgetCalendar } from "./components/widget-calendar";
export { WidgetFocusTimer } from "./components/widget-focus-timer";
export { WidgetQuickActions } from "./components/widget-quick-actions";
