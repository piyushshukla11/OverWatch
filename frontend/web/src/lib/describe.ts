// Plain-language descriptions of tool calls, so approvals can be judged at a glance.
const text = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));

export function describe(tool: string, args: Record<string, unknown>): string {
  const a = (k: string) => (args[k] === undefined || args[k] === null ? "" : text(args[k]));
  switch (tool) {
    case "terminal.run": return `Run a command in the sandbox: ${a("command")}`;
    case "files.read": return `Read the file ${a("path")}`;
    case "files.list": return `List the folder ${a("path") || "/workspace"}`;
    case "files.write": return `Write the file ${a("path")}`;
    case "files.delete": return `Delete ${a("path")}`;
    case "browser.open": return `Open ${a("url")} in the sandbox browser`;
    case "browser.read_page": return "Read the page open in the sandbox browser";
    case "browser.screenshot":
    case "desktop.screenshot": return "Look at the sandbox screen";
    case "desktop.click": return `Click at (${a("x")}, ${a("y")})`;
    case "desktop.type": return `Type: ${a("text")}`;
    case "desktop.key": return `Press ${a("key") || a("keys")}`;
    case "calendar.list_events": return "Read your calendar events";
    case "calendar.create_event": return "Create a calendar event";
    case "calendar.update_event": return "Change a calendar event";
    case "calendar.delete_event": return "Delete a calendar event";
    case "gmail.search": return "Search your mail";
    case "gmail.read_message": return "Read an email";
    case "gmail.create_draft": return "Save an email draft";
    default: return `Use ${tool}`;
  }
}

export const PROFILE_TEXT: Record<string, { title: string; blurb: string; examples: string[] }> = {
  coding: { title: "Coding", blurb: "Terminal and files in an isolated workspace.", examples: ["Clone https://github.com/octocat/Hello-World and summarise what is in it", "Write a Python script that renames photos by date, with tests"] },
  general: { title: "Web research", blurb: "A sandboxed browser, files and a screen.", examples: ["Find the latest stable Python release and write a short note about it"] },
  daily_routine: { title: "Daily routine", blurb: "Calendar and mail through the Google connector.", examples: ["Summarise today's calendar and unread mail into a digest"] },
};
export const profileText = (name: string) => PROFILE_TEXT[name] ?? { title: name, blurb: "", examples: [] };

// Task text is not stored by the server, so titles are remembered on this device.
const TITLES = "overwatch.titles";
const titles = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(TITLES) ?? "{}"); } catch { return {}; } };
export const rememberTitle = (id: string, title: string) => localStorage.setItem(TITLES, JSON.stringify({ ...titles(), [id]: title.slice(0, 120) }));
export const titleFor = (id: string, profile: string) => titles()[id] ?? `${profileText(profile).title} task`;

/** Policy reasons are written for the audit log; say the common ones plainly. */
export function whyAsked(reason: string): string {
  if (reason.startsWith("profile override")) return "This profile requires your approval for this tool.";
  if (reason.startsWith("network tool")) return "The command can reach the network.";
  if (reason.startsWith("tier=sensitive")) return "This action is marked sensitive by the policy.";
  if (reason.startsWith("escalated")) return "A safety rule flagged this call.";
  return reason;
}
