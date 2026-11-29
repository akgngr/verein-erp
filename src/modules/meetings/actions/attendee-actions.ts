"use server";

import { getDb } from "@/shared/db";
import type { ActionResult } from "@/shared/types/action";

import { ActionError, createAction, listActiveUserOptions } from "@/modules/auth/server";
import { listMemberOptions } from "@/modules/members/server";

import { canAssignProxy } from "../lib/proxy-voting";
import { meetingsPermissions } from "../permissions";
import {
  attendeeAddGuestSchema,
  attendeeAddMembersSchema,
  attendeeAddUsersSchema,
  attendeeMarkAllPresentSchema,
  attendeeRemoveSchema,
  attendeeUpdateSchema,
} from "../schemas/attendee";
import { assertMeetingEditable } from "../services/meeting-guards";

/**
 * Katılımcı işlemleri (5. bölüm md. 8): kullanıcılar listActiveUserOptions'tan
 * çoklu eklenir; konuk serbest metinle girilir; toplantı başına en fazla bir
 * Başkan ve bir Sekreter olabilir.
 */

async function loadMeetingForUpdate(meetingId: string) {
  const db = getDb();
  const meeting = await db.meeting.findFirst({
    where: { id: meetingId, deletedAt: null },
    select: { id: true, meetingNumber: true, title: true, status: true, deletedAt: true },
  });
  if (!meeting) throw new ActionError("meetings.errors.meetingNotFound");
  return meeting;
}

export async function addAttendeeUsersAction(
  input: unknown,
): Promise<ActionResult<{ added: number }>> {
  const run = createAction({
    permission: { definition: meetingsPermissions, action: "update" },
    schema: attendeeAddUsersSchema,
    handler: async ({ input, user, audit }) => {
      const db = getDb();
      const meeting = await loadMeetingForUpdate(input.meetingId);
      assertMeetingEditable(meeting, "content", user.role, meetingsPermissions);

      // KARAR: seçimler istemciden gelse de ad, sunucuda kullanıcı kaydından
      // yeniden okunur (anlık görüntü doğruluğu); pasif kullanıcı reddedilir.
      const activeUsers = await listActiveUserOptions();
      const activeById = new Map(activeUsers.map((option) => [option.id, option.label]));

      const existing = await db.meetingAttendee.findMany({
        where: { meetingId: meeting.id },
        select: { userId: true, role: true },
      });
      const existingUserIds = new Set(existing.map((attendee) => attendee.userId));
      let hasChairperson = existing.some((attendee) => attendee.role === "CHAIRPERSON");
      let hasSecretary = existing.some((attendee) => attendee.role === "SECRETARY");

      const rows: { userId: string; name: string; role: "CHAIRPERSON" | "SECRETARY" | "MEMBER" | "GUEST" }[] = [];
      for (const userId of input.userIds) {
        if (existingUserIds.has(userId)) continue; // bir kullanıcı toplantıya bir kez eklenir
        const label = activeById.get(userId);
        if (!label) {
          throw new ActionError("meetings.errors.userNotFound");
        }
        if (input.role === "CHAIRPERSON" && hasChairperson) {
          throw new ActionError("meetings.errors.chairExists");
        }
        if (input.role === "SECRETARY" && hasSecretary) {
          throw new ActionError("meetings.errors.secretaryExists");
        }
        // KARAR: aynı toplu ekleme içinde de tek başkan/sekreter kuralı korunur.
        if (input.role === "CHAIRPERSON") {
          hasChairperson = true;
        } else if (input.role === "SECRETARY") {
          hasSecretary = true;
        }
        rows.push({ userId, name: label, role: input.role });
      }
      if (rows.length === 0) {
        throw new ActionError("meetings.errors.usersAlreadyAdded");
      }

      await db.meetingAttendee.createMany({
        data: rows.map((row) => ({
          meetingId: meeting.id,
          userId: row.userId,
          name: row.name,
          role: row.role,
          attendance: "INVITED" as const,
        })),
      });

      await audit({
        action: "ATTENDEE_ADD",
        entity: "MeetingAttendee",
        entityId: meeting.id,
        after: { meetingNumber: meeting.meetingNumber, addedUsers: rows.length, role: input.role },
      });

      // N1c (#356): eklenen kullanıcılara bildirim (ekleyen hariç). Hata eklemeyi bozmaz.
      try {
        const { notify } = await import("@/modules/notifications/automation");
        const recipients = rows.map((row) => row.userId).filter((id) => id !== user.id);
        if (recipients.length) await notify({ type: "meetings.invited", recipients, ref: `meeting:${meeting.id}:invited`, params: { meetingId: meeting.id, title: meeting.title.slice(0, 200) } });
      } catch {
        console.error("[meetings] NOTIFY_INVITED_FAILED");
      }

      return { added: rows.length };
    },
  });

  return run(input) as Promise<ActionResult<{ added: number }>>;
}

export async function addAttendeeMembersAction(
  input: unknown,
): Promise<ActionResult<{ added: number }>> {
  const run = createAction({
    permission: { definition: meetingsPermissions, action: "update" },
    schema: attendeeAddMembersSchema,
    handler: async ({ input, user, audit }) => {
      const db = getDb();
      const meeting = await loadMeetingForUpdate(input.meetingId);
      assertMeetingEditable(meeting, "content", user.role, meetingsPermissions);

      // KARAR: ad, üye kaydından sunucuda okunur (anlık görüntü); ayrılmış/silinmiş üye reddedilir.
      const members = await listMemberOptions({ ids: input.memberIds });
      const memberById = new Map(members.map((member) => [member.id, member.label]));

      const existing = await db.meetingAttendee.findMany({
        where: { meetingId: meeting.id },
        select: { memberId: true, role: true },
      });
      const existingMemberIds = new Set(existing.map((attendee) => attendee.memberId));
      let hasChairperson = existing.some((attendee) => attendee.role === "CHAIRPERSON");
      let hasSecretary = existing.some((attendee) => attendee.role === "SECRETARY");

      const rows: { memberId: string; name: string }[] = [];
      for (const memberId of input.memberIds) {
        if (existingMemberIds.has(memberId)) continue; // bir üye toplantıya bir kez eklenir
        const label = memberById.get(memberId);
        if (!label) throw new ActionError("meetings.errors.memberNotFound");
        if (input.role === "CHAIRPERSON" && hasChairperson) throw new ActionError("meetings.errors.chairExists");
        if (input.role === "SECRETARY" && hasSecretary) throw new ActionError("meetings.errors.secretaryExists");
        if (input.role === "CHAIRPERSON") hasChairperson = true;
        else if (input.role === "SECRETARY") hasSecretary = true;
        rows.push({ memberId, name: label });
      }
      if (rows.length === 0) throw new ActionError("meetings.errors.membersAlreadyAdded");

      await db.meetingAttendee.createMany({
        data: rows.map((row) => ({
          meetingId: meeting.id,
          memberId: row.memberId,
          name: row.name,
          role: input.role,
          attendance: "INVITED" as const,
        })),
      });

      await audit({
        action: "ATTENDEE_ADD",
        entity: "MeetingAttendee",
        entityId: meeting.id,
        after: { meetingNumber: meeting.meetingNumber, addedMembers: rows.length, role: input.role },
      });

      return { added: rows.length };
    },
  });

  return run(input) as Promise<ActionResult<{ added: number }>>;
}

export async function addAttendeeGuestAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  const run = createAction({
    permission: { definition: meetingsPermissions, action: "update" },
    schema: attendeeAddGuestSchema,
    handler: async ({ input, user, audit }) => {
      const db = getDb();
      const meeting = await loadMeetingForUpdate(input.meetingId);
      assertMeetingEditable(meeting, "content", user.role, meetingsPermissions);

      const created = await db.meetingAttendee.create({
        data: {
          meetingId: meeting.id,
          userId: null,
          name: input.name,
          role: input.role,
          attendance: "INVITED",
        },
      });

      await audit({
        action: "ATTENDEE_ADD",
        entity: "MeetingAttendee",
        entityId: created.id,
        after: { meetingNumber: meeting.meetingNumber, guest: input.name, role: input.role },
      });

      return { id: created.id };
    },
  });

  return run(input) as Promise<ActionResult<{ id: string }>>;
}

export async function updateAttendeeAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  const run = createAction({
    permission: { definition: meetingsPermissions, action: "update" },
    schema: attendeeUpdateSchema,
    handler: async ({ input, user, audit }) => {
      const db = getDb();
      const attendee = await db.meetingAttendee.findFirst({
        where: { id: input.id },
        select: {
          id: true,
          memberId: true,
          role: true,
          attendance: true,
          proxyToAttendeeId: true,
          meeting: { select: { id: true, meetingNumber: true, status: true, deletedAt: true } },
        },
      });
      if (!attendee) throw new ActionError("meetings.errors.attendeeNotFound");
      assertMeetingEditable(attendee.meeting, "content", user.role, meetingsPermissions);

      // KARAR: en fazla bir Başkan ve bir Sekreter — başka katılımcıda aynı rol
      // varsa geçiş reddedilir (5. bölüm md. 8).
      if (
        (input.role === "CHAIRPERSON" || input.role === "SECRETARY") &&
        attendee.role !== input.role
      ) {
        const clash = await db.meetingAttendee.findFirst({
          where: { meetingId: attendee.meeting.id, role: input.role, id: { not: attendee.id } },
          select: { id: true },
        });
        if (clash) {
          throw new ActionError(
            input.role === "CHAIRPERSON"
              ? "meetings.errors.chairExists"
              : "meetings.errors.secretaryExists",
          );
        }
      }

      let nextProxyToAttendeeId =
        input.proxyToAttendeeId !== undefined ? input.proxyToAttendeeId : attendee.proxyToAttendeeId;

      if (input.attendance === "PRESENT" && attendee.attendance !== "PRESENT") {
        nextProxyToAttendeeId = null;
      } else if (input.attendance === "PRESENT" && input.proxyToAttendeeId === undefined) {
        nextProxyToAttendeeId = null;
      }

      if (
        attendee.memberId &&
        (input.attendance !== attendee.attendance || nextProxyToAttendeeId !== attendee.proxyToAttendeeId)
      ) {
        const reserved = await db.meetingVoteEligibility.findFirst({
          where: {
            memberId: attendee.memberId,
            vote: { meetingId: attendee.meeting.id, status: "OPEN" },
          },
          select: { voteId: true },
        });
        if (reserved) {
          throw new ActionError("meetings.errors.proxyLockedByOpenVote");
        }
      }

      if (nextProxyToAttendeeId) {
        const target = await db.meetingAttendee.findFirst({
          where: { id: nextProxyToAttendeeId, meetingId: attendee.meeting.id },
          select: { id: true, memberId: true, attendance: true, proxyToAttendeeId: true },
        });
        if (!target) {
          throw new ActionError("meetings.errors.attendeeNotFound");
        }
        const check = canAssignProxy(
          {
            id: attendee.id,
            memberId: attendee.memberId,
            attendance: input.attendance,
            proxyToAttendeeId: nextProxyToAttendeeId,
          },
          target,
        );
        if (!check.ok) {
          const errorKeyMap = {
            self: "meetings.errors.proxySelf",
            sourceNoMember: "meetings.errors.proxySourceNoMember",
            sourcePresent: "meetings.errors.proxySourcePresent",
            targetNotPresent: "meetings.errors.proxyTargetNotPresent",
            targetNoMember: "meetings.errors.proxyTargetNoMember",
            targetHasProxy: "meetings.errors.proxyTargetHasProxy",
          } as const;
          throw new ActionError(errorKeyMap[check.reason]);
        }
      }

      await db.meetingAttendee.update({
        where: { id: attendee.id },
        data: {
          role: input.role,
          attendance: input.attendance,
          proxyToAttendeeId: nextProxyToAttendeeId,
          note: input.note,
        },
      });

      if (attendee.attendance === "PRESENT" && input.attendance !== "PRESENT") {
        await db.meetingAttendee.updateMany({
          where: { meetingId: attendee.meeting.id, proxyToAttendeeId: attendee.id },
          data: { proxyToAttendeeId: null },
        });
      }

      await audit({
        action: "ATTENDEE_UPDATE",
        entity: "MeetingAttendee",
        entityId: attendee.id,
        after: {
          meetingNumber: attendee.meeting.meetingNumber,
          role: input.role,
          attendance: input.attendance,
          proxyToAttendeeId: nextProxyToAttendeeId,
        },
      });

      return { id: attendee.id };
    },
  });

  return run(input) as Promise<ActionResult<{ id: string }>>;
}

export async function removeAttendeeAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  const run = createAction({
    permission: { definition: meetingsPermissions, action: "update" },
    schema: attendeeRemoveSchema,
    handler: async ({ input, user, audit }) => {
      const db = getDb();
      const attendee = await db.meetingAttendee.findFirst({
        where: { id: input.id },
        select: {
          id: true,
          memberId: true,
          name: true,
          meeting: { select: { id: true, meetingNumber: true, status: true, deletedAt: true } },
        },
      });
      if (!attendee) throw new ActionError("meetings.errors.attendeeNotFound");
      assertMeetingEditable(attendee.meeting, "content", user.role, meetingsPermissions);

      if (attendee.memberId) {
        const reserved = await db.meetingVoteEligibility.findFirst({
          where: {
            memberId: attendee.memberId,
            vote: { meetingId: attendee.meeting.id, status: "OPEN" },
          },
          select: { voteId: true },
        });
        if (reserved) {
          throw new ActionError("meetings.errors.proxyLockedByOpenVote");
        }
      }

      await db.meetingAttendee.updateMany({
        where: { meetingId: attendee.meeting.id, proxyToAttendeeId: attendee.id },
        data: { proxyToAttendeeId: null },
      });
      await db.meetingAttendee.delete({ where: { id: attendee.id } });

      await audit({
        action: "ATTENDEE_REMOVE",
        entity: "MeetingAttendee",
        entityId: attendee.id,
        before: { meetingNumber: attendee.meeting.meetingNumber, name: attendee.name },
      });

      return { id: attendee.id };
    },
  });

  return run(input) as Promise<ActionResult<{ id: string }>>;
}

export async function markAllAttendeesPresentAction(
  input: unknown,
): Promise<ActionResult<{ updated: number }>> {
  const run = createAction({
    permission: { definition: meetingsPermissions, action: "update" },
    schema: attendeeMarkAllPresentSchema,
    handler: async ({ input, user, audit }) => {
      const db = getDb();
      const meeting = await loadMeetingForUpdate(input.meetingId);
      assertMeetingEditable(meeting, "content", user.role, meetingsPermissions);

      // KARAR: yalnızca INVITED katılımcılar PRESENT'e çekilir; Mazeretli/Katılmadı korunur.
      const result = await db.$transaction(async (tx) => {
        const invited = await tx.meetingAttendee.findMany({
          where: { meetingId: meeting.id, attendance: "INVITED" },
          select: { id: true, memberId: true },
        });
        const memberIds = invited.flatMap(({ memberId }) => memberId === null ? [] : [memberId]);
        const reserved = await tx.meetingVoteEligibility.findFirst({
          where: { memberId: { in: memberIds }, vote: { meetingId: meeting.id, status: "OPEN" } },
          select: { voteId: true },
        });
        if (reserved) throw new ActionError("meetings.errors.proxyLockedByOpenVote");

        return tx.meetingAttendee.updateMany({
          where: { meetingId: meeting.id, attendance: "INVITED", id: { in: invited.map(({ id }) => id) } },
          data: { attendance: "PRESENT", proxyToAttendeeId: null },
        });
      });

      await audit({
        action: "ATTENDEE_MARK_ALL",
        entity: "MeetingAttendee",
        entityId: meeting.id,
        after: { meetingNumber: meeting.meetingNumber, updated: result.count },
      });

      return { updated: result.count };
    },
  });

  return run(input) as Promise<ActionResult<{ updated: number }>>;
}
