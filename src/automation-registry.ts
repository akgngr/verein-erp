// Bu dosya syncModuleRegistry tarafından otomatik üretilir (pnpm module:sync); elle düzenlemeyin.
import "server-only";

import { isEventDefinition, isTaskDefinition, taskModuleKey, type EventDefinition, type TaskDefinition } from "@/shared/automation/define";

import * as documentsAutomationExports from "@/modules/documents/automation";
import * as meetingsAutomationExports from "@/modules/meetings/automation";
import * as membersAutomationExports from "@/modules/members/automation";
import * as donationsAutomationExports from "@/modules/donations/automation";
import * as organizationAutomationExports from "@/modules/organization/automation";
import * as usersAutomationExports from "@/modules/users/automation";
import * as systemAutomationExports from "@/modules/system/automation";
import * as aiAutomationExports from "@/modules/ai/automation";
import * as calendarAutomationExports from "@/modules/calendar/automation";
import * as crmAutomationExports from "@/modules/crm/automation";
import * as eventsAutomationExports from "@/modules/events/automation";
import * as exportsAutomationExports from "@/modules/exports/automation";
import * as feedbackAutomationExports from "@/modules/feedback/automation";
import * as inventoryAutomationExports from "@/modules/inventory/automation";
import * as mailAutomationExports from "@/modules/mail/automation";
import * as mailingsAutomationExports from "@/modules/mailings/automation";
import * as notificationsAutomationExports from "@/modules/notifications/automation";
import * as onlineformsAutomationExports from "@/modules/online-forms/automation";
import * as secretaryAutomationExports from "@/modules/secretary/automation";
import * as securitymonitorAutomationExports from "@/modules/security-monitor/automation";
import * as sponsorsAutomationExports from "@/modules/sponsors/automation";
import * as studentsAutomationExports from "@/modules/students/automation";
import * as tasksAutomationExports from "@/modules/tasks/automation";
import * as youthprotectionAutomationExports from "@/modules/youth-protection/automation";

const tasksOf = (moduleKey: string, exports: Record<string, unknown>): TaskDefinition[] =>
  Object.values(exports).filter(isTaskDefinition).map((task) => {
    if (taskModuleKey(task.key) !== moduleKey) throw new Error(`AUTOMATION_TASK_MODULE_MISMATCH: ${task.key}`);
    return task;
  });

const eventsOf = (moduleKey: string, exports: Record<string, unknown>): EventDefinition[] =>
  Object.values(exports).filter(isEventDefinition).map((event) => {
    if (taskModuleKey(event.key) !== moduleKey) throw new Error(`AUTOMATION_EVENT_MODULE_MISMATCH: ${event.key}`);
    return event;
  });

/** Modüllerin güvenilir arka plan görevleri (src/modules/<modül>/automation.ts). */
export const moduleAutomationTasks: TaskDefinition[] = [
  ...tasksOf("documents", documentsAutomationExports),
  ...tasksOf("meetings", meetingsAutomationExports),
  ...tasksOf("members", membersAutomationExports),
  ...tasksOf("donations", donationsAutomationExports),
  ...tasksOf("organization", organizationAutomationExports),
  ...tasksOf("users", usersAutomationExports),
  ...tasksOf("system", systemAutomationExports),
  ...tasksOf("ai", aiAutomationExports),
  ...tasksOf("calendar", calendarAutomationExports),
  ...tasksOf("crm", crmAutomationExports),
  ...tasksOf("events", eventsAutomationExports),
  ...tasksOf("exports", exportsAutomationExports),
  ...tasksOf("feedback", feedbackAutomationExports),
  ...tasksOf("inventory", inventoryAutomationExports),
  ...tasksOf("mail", mailAutomationExports),
  ...tasksOf("mailings", mailingsAutomationExports),
  ...tasksOf("notifications", notificationsAutomationExports),
  ...tasksOf("online-forms", onlineformsAutomationExports),
  ...tasksOf("secretary", secretaryAutomationExports),
  ...tasksOf("security-monitor", securitymonitorAutomationExports),
  ...tasksOf("sponsors", sponsorsAutomationExports),
  ...tasksOf("students", studentsAutomationExports),
  ...tasksOf("tasks", tasksAutomationExports),
  ...tasksOf("youth-protection", youthprotectionAutomationExports),
];

/** Modüllerin yayımladığı olaylar (iş akışı tetikleyicileri). */
export const moduleAutomationEvents: EventDefinition[] = [
  ...eventsOf("documents", documentsAutomationExports),
  ...eventsOf("meetings", meetingsAutomationExports),
  ...eventsOf("members", membersAutomationExports),
  ...eventsOf("donations", donationsAutomationExports),
  ...eventsOf("organization", organizationAutomationExports),
  ...eventsOf("users", usersAutomationExports),
  ...eventsOf("system", systemAutomationExports),
  ...eventsOf("ai", aiAutomationExports),
  ...eventsOf("calendar", calendarAutomationExports),
  ...eventsOf("crm", crmAutomationExports),
  ...eventsOf("events", eventsAutomationExports),
  ...eventsOf("exports", exportsAutomationExports),
  ...eventsOf("feedback", feedbackAutomationExports),
  ...eventsOf("inventory", inventoryAutomationExports),
  ...eventsOf("mail", mailAutomationExports),
  ...eventsOf("mailings", mailingsAutomationExports),
  ...eventsOf("notifications", notificationsAutomationExports),
  ...eventsOf("online-forms", onlineformsAutomationExports),
  ...eventsOf("secretary", secretaryAutomationExports),
  ...eventsOf("security-monitor", securitymonitorAutomationExports),
  ...eventsOf("sponsors", sponsorsAutomationExports),
  ...eventsOf("students", studentsAutomationExports),
  ...eventsOf("tasks", tasksAutomationExports),
  ...eventsOf("youth-protection", youthprotectionAutomationExports),
];
