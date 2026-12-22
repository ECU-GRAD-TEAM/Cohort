import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const ChannelParams = z.object({ id: z.string().uuid() });
const PersonParams = z.object({ userId: z.string().uuid() });
const MessageBody = z.object({ body: z.string().trim().min(1).max(10000), contextTag: z.string().trim().max(180).optional(), replyToId: z.string().uuid().optional() }).strict();
const MessageParams = z.object({ id: z.string().uuid() });
const ReportParams = z.object({ id: z.string().uuid() });
const NotificationParams = z.object({ id: z.string().uuid() });
const NotificationPreferencesBody = z.object({
  preferences: z.record(z.string(), z.union([z.boolean(), z.string()])),
}).strict().superRefine(({ preferences }, ctx) => {
  const allowed = new Set(['assignments','quizzes','exams','announcements','chats','appointments','petitions','registrations','supportTickets','auditAlerts','events','surveys','attendance','emailDigest','pushAlerts','quietStart','reduceMotion']);
  for (const [key, value] of Object.entries(preferences)) {
    if (!allowed.has(key) || (key === 'quietStart' ? typeof value !== 'string' : typeof value !== 'boolean')) {
      ctx.addIssue({ code: 'custom', path: ['preferences', key], message: 'Unsupported notification preference.' });
    }
  }
});
const ReportBody = z.object({ reason: z.enum(["Harassment", "Spam", "Threats", "Privacy", "Other"]) }).strict();
const ReportResolution = z.object({ status: z.enum(["actioned", "dismissed"]), hideMessage: z.boolean().default(false) }).strict();
const CreateGroupBody = z.object({ name: z.string().trim().min(2).max(80), memberIds: z.array(z.string().uuid()).max(50).default([]) }).strict();
const GroupMemberBody = z.object({ userId: z.string().uuid() }).strict();
const PostingPermissionBody = z.object({ blocked: z.boolean() }).strict();
const GroupRoleBody = z.object({ role: z.enum(["moderator", "member"]) }).strict();
const PinnedMessageBody = z.object({ messageId: z.string().uuid().nullable() }).strict();
const GroupNotificationBody = z.object({ mutedUntil: z.string().datetime({ offset: true }).nullable() }).strict();
const MessageHistoryQuery = z.object({ before: z.string().datetime({ offset: true }).optional(), search: z.string().trim().max(120).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).strict();
type GroupMemberRow = { user_id: string; display_name: string; role: string; posting_blocked_until: Date | null; notifications_muted_until: Date | null };
type ReportRow = { id: string; message_id: string; reason: string; status: string; created_at: Date; message_body: string; sender_name: string; channel_id: string; channel_name: string | null; reporter_name: string };
type ChannelRow = { id: string; kind: "course" | "direct" | "group"; name: string | null; created_at: Date; other_user_id: string | null; other_name: string | null; other_user_type: string | null; last_body: string | null; last_created_at: Date | null; unread_count: number; pinned_message_id: string | null; pinned_body: string | null; pinned_sender_name: string | null; pinned_created_at: Date | null };
type PersonRow = { id: string; display_name: string; user_type: string };
type MessageRow = { id: string; sender_id: string; sender_name: string; sender_type: string; body: string; attachments: unknown[]; created_at: Date; reply_to_id: string | null; reply_to_body: string | null; reply_to_sender: string | null; reactions: unknown[] };

export const communicationRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/communication/channels", async (request) => request.withDb(async (tx) => {
    return tx.$queryRaw<ChannelRow[]>`with directory as (select d.user_id,d.display_name,d.user_type::text as user_type from public.directory_search(null,200) d)
      select c.id,c.kind::text,c.name,c.created_at,
      other_member.user_id as other_user_id,other_profile.display_name as other_name,other_profile.user_type as other_user_type,
      last_message.body as last_body,last_message.created_at as last_created_at,
      c.pinned_message_id,pinned_message.body as pinned_body,pinned_sender.display_name as pinned_sender_name,pinned_message.created_at as pinned_created_at,
      (select count(*)::int from public.messages unread where unread.channel_id=c.id and unread.sender_id<>${request.user.sub}::uuid
        and unread.deleted_at is null and not unread.is_hidden and unread.created_at>coalesce(my_member.last_read_at,my_member.joined_at)) as unread_count
      from public.channel_members my_member
      join public.channels c on c.id=my_member.channel_id and c.tenant_id=my_member.tenant_id
      left join lateral (select cm.user_id from public.channel_members cm where cm.channel_id=c.id and cm.user_id<>${request.user.sub}::uuid order by cm.joined_at limit 1) other_member on c.kind='direct'
      left join directory other_profile on other_profile.user_id=other_member.user_id
      left join public.messages pinned_message on pinned_message.id=c.pinned_message_id and pinned_message.channel_id=c.id and pinned_message.tenant_id=c.tenant_id and pinned_message.deleted_at is null and not pinned_message.is_hidden
      left join directory pinned_sender on pinned_sender.user_id=pinned_message.sender_id
      left join lateral (select m.body,m.created_at from public.messages m where m.channel_id=c.id and m.deleted_at is null and not m.is_hidden order by m.created_at desc limit 1) last_message on true
      where my_member.user_id=${request.user.sub}::uuid and c.archived_at is null
      order by coalesce(last_message.created_at,c.created_at) desc limit 200`;
  }));

  api.get("/communication/people", async (request) => request.withDb(async (tx) => {
    return tx.$queryRaw<PersonRow[]>`select d.user_id as id,d.display_name,d.user_type::text
      from public.directory_search(null,200) d
      where d.user_id<>${request.user.sub}::uuid
        and private.field_visible_to_me(d.user_id,d.user_type,'direct_messages')
      order by d.display_name limit 200`;
  }));

  api.get("/communication/group-people", async (request) => request.withDb(async (tx) => {
    return tx.$queryRaw<PersonRow[]>`select d.user_id as id,d.display_name,d.user_type::text
      from public.directory_search(null,200) d
      where d.user_id<>${request.user.sub}::uuid order by d.display_name limit 200`;
  }));

  api.post("/communication/direct/:userId", { schema: { params: PersonParams } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`select public.start_direct_channel(${request.params.userId}::uuid) as id`;
    if (!rows[0]) throw new ApiError(404, "not_found", "This person cannot be contacted.");
    return rows[0];
  }));

  api.get("/communication/channels/:id/messages", { schema: { params: ChannelParams, querystring: MessageHistoryQuery } }, async (request) => request.withDb(async (tx) => {
    const { before, search, limit } = request.query;
    const needle = search?.trim() || null;
    const rows = await tx.$queryRaw<MessageRow[]>`with directory as (
        select d.user_id,d.display_name,d.user_type::text as user_type from public.directory_search(null,200) d
      ), page as (
        select m.id,m.tenant_id,m.sender_id,m.body,m.attachments,m.created_at,m.reply_to_id
        from public.messages m
        where m.channel_id=${request.params.id}::uuid and m.deleted_at is null and not m.is_hidden
          and exists (select 1 from public.channel_members mine where mine.channel_id=m.channel_id and mine.user_id=${request.user.sub}::uuid)
          and (${before ?? null}::timestamptz is null or m.created_at<${before ?? null}::timestamptz)
          and (${needle}::text is null or m.body ilike ('%' || ${needle}::text || '%'))
        order by m.created_at desc limit ${limit}
      )
      select page.id,page.sender_id,p.display_name as sender_name,p.user_type as sender_type,
        page.body,page.attachments,page.created_at,page.reply_to_id,
        parent.body as reply_to_body,parent_sender.display_name as reply_to_sender,
        coalesce((select jsonb_agg(jsonb_build_object('emoji', grouped.emoji, 'count', grouped.reaction_count, 'reacted', grouped.reacted))
          from (select r.emoji,count(*)::int as reaction_count,bool_or(r.user_id=${request.user.sub}::uuid) as reacted
            from public.message_reactions r where r.message_id=page.id and r.tenant_id=page.tenant_id
            group by r.emoji) grouped), '[]'::jsonb) as reactions
      from page
      left join directory p on p.user_id=page.sender_id
      left join public.messages parent on parent.id=page.reply_to_id and parent.tenant_id=page.tenant_id
        and parent.channel_id=${request.params.id}::uuid and parent.deleted_at is null and not parent.is_hidden
      left join directory parent_sender on parent_sender.user_id=parent.sender_id
      order by page.created_at asc`;
    if (!needle && !before) await tx.$executeRaw`update public.channel_members set last_read_at=now()
      where channel_id=${request.params.id}::uuid and user_id=${request.user.sub}::uuid`;
    return rows;
  }));

  api.post("/communication/channels/:id/messages", { schema: { params: ChannelParams, body: MessageBody } }, async (request) => request.withDb(async (tx) => {
    const attachments = request.body.contextTag ? [{ kind: "academic_reference", label: request.body.contextTag }] : [];
    const rows = await tx.$queryRaw<MessageRow[]>`insert into public.messages (tenant_id,channel_id,sender_id,body,attachments,reply_to_id)
      select u.tenant_id,${request.params.id}::uuid,u.id,${request.body.body},${JSON.stringify(attachments)}::jsonb,${request.body.replyToId ?? null}::uuid
      from public.users u where u.id=${request.user.sub}::uuid
      returning id,sender_id,(select d.display_name from public.directory_search(null,200) d where d.user_id=${request.user.sub}::uuid limit 1) as sender_name,
        (select d.user_type::text from public.directory_search(null,200) d where d.user_id=${request.user.sub}::uuid limit 1) as sender_type,body,attachments,created_at`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You cannot send a message to this channel.");
    return rows[0];
  }));
  api.post("/communication/groups", { schema: { body: CreateGroupBody } }, async (request) => request.withDb(async (tx) => {
    const created = await tx.$queryRaw<{ id: string }[]>`insert into public.channels (tenant_id,kind,name,created_by)
      select u.tenant_id,'group'::public.channel_kind,${request.body.name},u.id
      from public.users u where u.id=${request.user.sub}::uuid and u.status='active'
      returning id`;
    if (!created[0]) throw new ApiError(403, "forbidden", "You cannot create a group in this university.");
    const owner = await tx.$queryRaw<{ user_id: string }[]>`insert into public.channel_members (channel_id,user_id,tenant_id,role)
      select c.id,u.id,c.tenant_id,'owner'::public.channel_role from public.channels c
      join public.users u on u.id=${request.user.sub}::uuid and u.tenant_id=c.tenant_id
      where c.id=${created[0].id}::uuid returning user_id`;
    if (!owner[0]) throw new ApiError(403, "forbidden", "You cannot create this group.");
    const ids = [...new Set(request.body.memberIds)].filter((id) => id !== request.user.sub);
    if (ids.length) {
      const added = await tx.$queryRaw<{ user_id: string }[]>`insert into public.channel_members (channel_id,user_id,tenant_id,role)
        select c.id,u.id,c.tenant_id,'member'::public.channel_role from public.channels c
        join public.users u on u.tenant_id=c.tenant_id and u.id=any(${ids}::uuid[]) and u.status='active'
        where c.id=${created[0].id}::uuid returning user_id`;
      if (added.length !== ids.length) throw new ApiError(422, "rule_violation", "One or more selected members are not active in your university.");
    }
    return { id: created[0].id, name: request.body.name };
  }));

  api.get("/communication/groups/:id/members", { schema: { params: ChannelParams } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<GroupMemberRow[]>`select cm.user_id,d.display_name,cm.role::text,cm.posting_blocked_until,
        case when cm.user_id=${request.user.sub}::uuid then cm.notifications_muted_until else null end as notifications_muted_until
      from public.channel_members cm
      left join public.directory_search(null,200) d on d.user_id=cm.user_id
      where cm.channel_id=${request.params.id}::uuid and exists (
        select 1 from public.channels c where c.id=cm.channel_id and c.kind='group'
      ) order by case cm.role when 'owner' then 0 when 'moderator' then 1 else 2 end,d.display_name`;
    return rows;
  }));

  api.post("/communication/groups/:id/members", { schema: { params: ChannelParams, body: GroupMemberBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ user_id: string }[]>`insert into public.channel_members (channel_id,user_id,tenant_id,role)
      select c.id,u.id,c.tenant_id,'member'::public.channel_role from public.channels c
      join public.users u on u.tenant_id=c.tenant_id and u.id=${request.body.userId}::uuid and u.status='active'
      where c.id=${request.params.id}::uuid and c.kind='group' returning user_id`;
    if (!rows[0]) throw new ApiError(404, "not_found", "The group or eligible member was not found.");
    return rows[0];
  }));

  api.delete("/communication/groups/:id/members/:userId", { schema: { params: z.object({ id: z.string().uuid(), userId: z.string().uuid() }) } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ user_id: string }[]>`delete from public.channel_members cm using public.channels c
      where cm.channel_id=c.id and cm.channel_id=${request.params.id}::uuid and cm.user_id=${request.params.userId}::uuid
        and c.kind='group' and cm.role<>'owner' returning cm.user_id`;
    if (!rows[0]) throw new ApiError(404, "not_found", "The group member was not found or cannot be removed.");
    return rows[0];
  }));

  api.patch("/communication/groups/:id/notifications", { schema: { params: ChannelParams, body: GroupNotificationBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ notifications_muted_until: Date | null }[]>`update public.channel_members cm
      set notifications_muted_until=${request.body.mutedUntil}::timestamptz
      from public.channels c
      where cm.channel_id=c.id and cm.tenant_id=c.tenant_id
        and cm.channel_id=${request.params.id}::uuid and cm.user_id=${request.user.sub}::uuid
        and c.kind='group' and c.archived_at is null
      returning cm.notifications_muted_until`;
    if (!rows[0]) throw new ApiError(404, "not_found", "The group membership was not found.");
    return { muted_until: rows[0].notifications_muted_until };
  }));

  api.patch("/communication/groups/:id/pinned", { schema: { params: ChannelParams, body: PinnedMessageBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ message_id: string | null }[]>`select private.set_group_pinned_message(
      ${request.params.id}::uuid,${request.body.messageId}::uuid
    ) as message_id`;
    const row = rows[0];
    if (!row) throw new ApiError(404, "not_found", "The group or announcement was not found.");
    return { message_id: row.message_id };
  }));

  api.patch("/communication/groups/:id/members/:userId/role", { schema: { params: z.object({ id: z.string().uuid(), userId: z.string().uuid() }), body: GroupRoleBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ role: string }[]>`select private.set_group_member_role(
      ${request.params.id}::uuid,${request.params.userId}::uuid,${request.body.role}::public.channel_role
    )::text as role`;
    if (!rows[0]) throw new ApiError(404, "not_found", "The group member was not found.");
    return { user_id: request.params.userId, role: rows[0].role };
  }));

  api.patch("/communication/groups/:id/members/:userId/posting", { schema: { params: z.object({ id: z.string().uuid(), userId: z.string().uuid() }), body: PostingPermissionBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ posting_blocked_until: Date | null }[]>`select private.set_group_member_posting(
      ${request.params.id}::uuid,${request.params.userId}::uuid,${request.body.blocked}
    ) as posting_blocked_until`;
    if (!rows[0]) throw new ApiError(404, "not_found", "The group member was not found.");
    return { user_id: request.params.userId, posting_blocked_until: rows[0].posting_blocked_until };
  }));

  const ReactionParams = z.object({ id: z.string().uuid() });
  const ReactionBody = z.object({ emoji: z.enum(["👍", "❤️", "😂", "🎉", "😮", "🙏"]) }).strict();
  const ReactionDeleteParams = z.object({ id: z.string().uuid(), emoji: z.enum(["👍", "❤️", "😂", "🎉", "😮", "🙏"]) });

  api.post("/communication/messages/:id/reactions", { schema: { params: ReactionParams, body: ReactionBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ message_id: string }[]>`insert into public.message_reactions (tenant_id,message_id,user_id,emoji)
      select m.tenant_id,m.id,${request.user.sub}::uuid,${request.body.emoji}
      from public.messages m join public.channels c on c.id=m.channel_id and c.tenant_id=m.tenant_id
      where m.id=${request.params.id}::uuid and m.deleted_at is null and not m.is_hidden
        and c.archived_at is null
        and exists (select 1 from public.channel_members cm where cm.channel_id=m.channel_id and cm.user_id=${request.user.sub}::uuid)
      on conflict (message_id,user_id,emoji) do nothing returning message_id`;
    if (rows[0]) return rows[0];
    const existing = await tx.$queryRaw<{ message_id: string }[]> `select r.message_id from public.message_reactions r
      join public.messages m on m.id=r.message_id and m.tenant_id=r.tenant_id
      where r.message_id=${request.params.id}::uuid and r.user_id=${request.user.sub}::uuid
        and r.emoji=${request.body.emoji} and m.deleted_at is null and not m.is_hidden
        and exists (select 1 from public.channel_members cm where cm.channel_id=m.channel_id and cm.user_id=${request.user.sub}::uuid)
      limit 1`;
    if (!existing[0]) throw new ApiError(404, "not_found", "This message cannot be reacted to.");
    return existing[0];
  }));

  api.delete("/communication/messages/:id/reactions/:emoji", { schema: { params: ReactionDeleteParams } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ message_id: string }[]>`delete from public.message_reactions r
      using public.messages m
      where r.message_id=m.id and r.tenant_id=m.tenant_id
        and r.message_id=${request.params.id}::uuid and r.user_id=${request.user.sub}::uuid
        and r.emoji=${request.params.emoji}
        and exists (select 1 from public.channel_members cm where cm.channel_id=m.channel_id and cm.user_id=${request.user.sub}::uuid)
      returning r.message_id`;
    return { message_id: rows[0]?.message_id ?? request.params.id, removed: Boolean(rows[0]) };
  }));

  api.post("/communication/messages/:id/reports", { schema: { params: MessageParams, body: ReportBody } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`insert into public.message_reports (tenant_id,message_id,reporter_id,reason)
      select m.tenant_id,m.id,${request.user.sub}::uuid,${request.body.reason}
      from public.messages m where m.id=${request.params.id}::uuid and m.deleted_at is null
        and not m.is_hidden and m.sender_id<>${request.user.sub}::uuid
        and exists (select 1 from public.channel_members cm where cm.channel_id=m.channel_id and cm.user_id=${request.user.sub}::uuid)
      returning id`;
    if (!rows[0]) throw new ApiError(404, "not_found", "This message cannot be reported.");
    return rows[0];
  }));

  api.get("/communication/notification-preferences", async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ ui_preferences: Record<string, boolean | string> | null; quiet_hours_start: string | null }[]>`select ui_preferences,quiet_hours_start
      from public.notification_preferences
      where user_id=${request.user.sub}::uuid and tenant_id=private.tenant_id() limit 1`;
    return { preferences: { ...(rows[0]?.ui_preferences ?? {}), ...(rows[0]?.quiet_hours_start ? { quietStart: rows[0].quiet_hours_start.slice(0, 5) } : {}) } };
  }));

  api.patch("/communication/notification-preferences", { schema: { body: NotificationPreferencesBody } }, async (request) => request.withDb(async (tx) => {
    const preferences = JSON.stringify(request.body.preferences);
    const rows = await tx.$queryRaw<{ ui_preferences: Record<string, boolean | string> }[]>`insert into public.notification_preferences
      (user_id,tenant_id,ui_preferences,quiet_hours_start)
      values (${request.user.sub}::uuid,private.tenant_id(),${preferences}::jsonb,case when ${Object.hasOwn(request.body.preferences, 'quietStart')} then nullif(${request.body.preferences.quietStart ?? ''},'')::time else null end)
      on conflict (user_id) do update set ui_preferences=public.notification_preferences.ui_preferences || excluded.ui_preferences,
        quiet_hours_start=case when ${Object.hasOwn(request.body.preferences, 'quietStart')} then excluded.quiet_hours_start else public.notification_preferences.quiet_hours_start end
      returning ui_preferences`;
    return { preferences: rows[0]?.ui_preferences ?? request.body.preferences };
  }));

  api.get("/communication/notifications", async (request) => request.withDb(async (tx) => {
    return tx.$queryRaw<{ id: string; category: string; severity: string; title: string; body: string | null; link: string | null; data: unknown; created_at: Date; read_at: Date | null }[]>`select id,category,severity::text,title,body,link,data,created_at,read_at
      from public.notifications
      where user_id=${request.user.sub}::uuid and tenant_id=private.tenant_id()
      order by created_at desc limit 100`;
  }));

  api.patch("/communication/notifications/:id/read", { schema: { params: NotificationParams } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`update public.notifications set read_at=coalesce(read_at,now())
      where id=${request.params.id}::uuid and user_id=${request.user.sub}::uuid and tenant_id=private.tenant_id()
      returning id`;
    if (!rows[0]) throw new ApiError(404, "not_found", "The notification was not found.");
    return rows[0];
  }));

  api.patch("/communication/notifications/read-all", async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`update public.notifications set read_at=now()
      where user_id=${request.user.sub}::uuid and tenant_id=private.tenant_id() and read_at is null
      returning id`;
    return { updated: rows.length };
  }));

  api.get("/communication/reports", async (request) => request.withDb(async (tx) => {
    const access = await tx.$queryRaw<{ can_moderate: boolean }[]>`select exists (
      select 1 from public.channel_members cm where cm.user_id=${request.user.sub}::uuid
        and cm.role in ('owner','moderator')
    ) as can_moderate`;
    const canModerate = Boolean(access[0]?.can_moderate);
    if (!canModerate) return { canModerate: false, reports: [] as ReportRow[] };
    const reports = await tx.$queryRaw<ReportRow[]>`with directory as (
      select d.user_id,d.display_name from public.directory_search(null,200) d
    )
    select r.id,r.message_id,r.reason,r.status::text,r.created_at,m.body as message_body,
      sender.display_name as sender_name,m.channel_id,c.name as channel_name,reporter.display_name as reporter_name
    from public.message_reports r
    join public.messages m on m.id=r.message_id and m.tenant_id=r.tenant_id
    join public.channels c on c.id=m.channel_id and c.tenant_id=m.tenant_id
    left join directory sender on sender.user_id=m.sender_id
    left join directory reporter on reporter.user_id=r.reporter_id
    where r.status='open' and exists (
      select 1 from public.channel_members cm where cm.channel_id=m.channel_id
        and cm.user_id=${request.user.sub}::uuid and cm.role in ('owner','moderator')
    )
    order by r.created_at asc limit 100`;
    return { canModerate: true, reports };
  }));

  api.patch("/communication/reports/:id", { schema: { params: ReportParams, body: ReportResolution } }, async (request) => request.withDb(async (tx) => {
    const report = await tx.$queryRaw<{ message_id: string }[]>`select message_id from public.message_reports
      where id=${request.params.id}::uuid and status='open'`;
    if (!report[0]) throw new ApiError(404, "not_found", "This open report was not found.");
    if (request.body.hideMessage) {
      await tx.$executeRaw`update public.messages set is_hidden=true where id=${report[0].message_id}::uuid`;
    }
    const updated = await tx.$queryRaw<{ id: string; status: string }[]>`update public.message_reports
      set status=${request.body.status}::public.report_status,handled_by=${request.user.sub}::uuid,handled_at=now()
      where id=${request.params.id}::uuid and status='open' returning id,status::text`;
    if (!updated[0]) throw new ApiError(403, "forbidden", "You cannot resolve this report.");
    return updated[0];
  }));

};
