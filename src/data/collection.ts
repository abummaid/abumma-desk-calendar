export type CalendarDesign = {
  id: string;
  code: string;
  tone: string;
  accent: string;
  paper: string;
};

// These values define the visual treatment only; copy and titles live in the content database.
export const calendarDesigns: CalendarDesign[] = [
  { id: "design-a", code: "DESIGN A", tone: "sand", accent: "#a77c54", paper: "#f6efe3" },
  { id: "design-b", code: "DESIGN B", tone: "sage", accent: "#65735d", paper: "#e9eddf" },
  { id: "design-c", code: "DESIGN C", tone: "rose", accent: "#a96d65", paper: "#f5e7df" },
  { id: "design-d", code: "DESIGN D", tone: "blue", accent: "#647787", paper: "#e8edf0" },
  { id: "design-e", code: "DESIGN E", tone: "butter", accent: "#a17d38", paper: "#f4edcf" },
  { id: "design-f", code: "DESIGN F", tone: "clay", accent: "#a76d4c", paper: "#f0e2d5" },
  { id: "design-g", code: "DESIGN G", tone: "lilac", accent: "#82708e", paper: "#eee8f0" },
  { id: "design-h", code: "DESIGN H", tone: "olive", accent: "#79774b", paper: "#ededdb" },
  { id: "design-i", code: "DESIGN I", tone: "coral", accent: "#bb7058", paper: "#f5e5dc" },
  { id: "design-j", code: "DESIGN J", tone: "stone", accent: "#73716a", paper: "#eae8e2" },
];
