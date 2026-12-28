import { z } from "zod";
import { get } from "../store";
import { getSettings } from "../messaging/settings";
import { setTask, deleteTask, tasksFor } from "../api/workspace";
import { addContact, contactsFor, deleteContact, localTime, telHref, updateContact } from "./contacts";
import { addField, deleteField, listFields, setValues, valuesFor } from "./fields";
import { deleteInteraction, interactionsFor, logInteraction } from "./interactions";
import { findDuplicates, listMerges, mergeContacts, mergeLeads, previewContactMerge, previewMerge, undoMerge } from "./merge";
import { callScript, markSocialSent, profileUrl, socialAssist, socialChannels } from "./social";
import { addCrmTask, calendar, listCrmTasks, rescheduleTask } from "./tasks";
import { forgetTag, listTags, setTagColour } from "./tags";
import { roi, roiCsv, ROI_GROUPS, type RoiGroup } from "./roi";
import { unifiedTimeline } from "./timeline";

const sender = () => getSettings().sender || process.env.STUDIO_SENDER || "";

/** Everything the lead's CRM tab needs. */
export function leadCrm(leadId: string, origin: string) {
  const l = get(leadId);
  const contacts = contactsFor(leadId).map((c) => ({ ...c, tel: telHref(c.phone), localTime: localTime(c.timezone) }));
  return {
    contacts,
    interactions: interactionsFor(leadId),
    tasks: tasksFor(leadId),
    fieldDefs: listFields(),
    fieldValues: valuesFor(leadId),
    script: callScript(l, origin, sender()),
    leadTel: telHref(l.profile.phone),
    social: Object.fromEntries(socialChannels.map((c) => [c, { ...socialAssist(l, c, origin, sender()), profileUrl: profileUrl(l, c) }])),
    timeline: unifiedTimeline(l, 200),
  };
}

const id = z.string().min(1).max(80);
/** Operations on one lead: contacts, custom values, calls, meetings, tasks, hand-sent social messages. */
export function leadCrmOp(leadId: string, b: Record<string, unknown>) {
  const op = z.string().parse(b.op);
  switch (op) {
    case "contact.add": return void addContact(leadId, b);
    case "contact.update": return void updateContact(leadId, id.parse(b.contactId), b);
    case "contact.delete": return void deleteContact(leadId, id.parse(b.contactId));
    case "contact.merge": return void mergeContacts(leadId, id.parse(b.keepId), id.parse(b.dropId), { confirm: b.confirm === true });
    case "fields.set": return void setValues(leadId, b.values);
    case "call.log": return void logInteraction(leadId, "call", b);
    case "meeting.log": return void logInteraction(leadId, "meeting", b);
    case "interaction.delete": return void deleteInteraction(leadId, id.parse(b.entryId));
    case "task.add": return void addCrmTask(leadId, b);
    case "task.toggle": return void setTask(leadId, id.parse(b.taskId), z.boolean().parse(b.done));
    case "task.delete": return void deleteTask(leadId, id.parse(b.taskId));
    case "social.sent": return void markSocialSent(leadId, b);
    default: throw Error("Action unavailable");
  }
}

export function crmGet(part: string, q: URLSearchParams) {
  switch (part) {
    case "tags": return { tags: listTags() };
    case "fields": return { fields: listFields() };
    case "setup": return { tags: listTags(), fields: listFields() };
    case "calendar": return calendar(q.get("month") ?? new Date().toISOString().slice(0, 7));
    case "tasks": return { tasks: listCrmTasks({ done: q.get("done") === "1" ? true : q.get("done") === "0" ? false : undefined, from: q.get("from") || undefined, to: q.get("to") || undefined }) };
    case "roi": return roi(q.get("range") ?? "all");
    case "duplicates": return { groups: findDuplicates() };
    case "merges": return { merges: listMerges() };
    default: throw Error("Unknown request");
  }
}
export function roiCsvFor(q: URLSearchParams) {
  const g = (q.get("group") ?? "source") as RoiGroup;
  if (!ROI_GROUPS.includes(g)) throw Error("Unknown export");
  return roiCsv(roi(q.get("range") ?? "all"), g);
}

/** Global operations: tag colours, field definitions, task moves, merges. */
export function crmOp(b: Record<string, unknown>) {
  const op = z.string().parse(b.op);
  switch (op) {
    case "tag.colour": return setTagColour(b.name, b.colour), {};
    case "tag.forget": return forgetTag(b.name), {};
    case "field.add": return { id: addField(b) };
    case "field.delete": return deleteField(id.parse(b.fieldId)), {};
    case "task.reschedule": return rescheduleTask(id.parse(b.taskId), b.due, b.time), {};
    case "merge.preview": return { preview: previewMerge(b.primaryId, b.secondaryId) };
    case "merge.apply": return { id: mergeLeads(b.primaryId, b.secondaryId, { confirm: b.confirm === true }) };
    case "merge.undo": return undoMerge(b.mergeId);
    case "contact.mergePreview": return previewContactMerge(z.uuid().parse(b.leadId), id.parse(b.keepId), id.parse(b.dropId));
    default: throw Error("Action unavailable");
  }
}
