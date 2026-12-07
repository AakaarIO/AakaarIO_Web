/* Fixed dashboard catalogues (not user data): the suggested questions for
   the AI panel and the integrations offered on the dashboard. */

export const aiSuggestions = [
  "Show me leads by source",
  "What's my forecast?",
  "Top performing campaigns",
];

export interface Integration {
  id: string;
  name: string;
  /** Local brand artwork keeps the dashboard independent of remote CDNs. */
  logo: string;
}

export const integrations: Integration[] = [
  { id: "i1", name: "Google", logo: "/integrations/google.svg" },
  { id: "i2", name: "Slack", logo: "/integrations/slack.svg" },
  { id: "i3", name: "Outlook", logo: "/integrations/outlook.svg" },
  { id: "i4", name: "Mailchimp", logo: "/integrations/mailchimp.svg" },
  { id: "i5", name: "HubSpot", logo: "/integrations/hubspot.svg" },
  { id: "i6", name: "Skype", logo: "/integrations/skype.svg" },
  { id: "i7", name: "Zoom", logo: "/integrations/zoom.svg" },
];
