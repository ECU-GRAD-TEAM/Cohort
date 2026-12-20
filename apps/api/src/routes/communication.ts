import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { ApiError } from "../errors.ts";

const ChannelParams = z.object({ id: z.string().uuid() });
const PersonParams = z.object({ userId: z.string().uuid() });
const MessageBody = z.object({ body: z.string().trim().min(1).max(10000), contextTag: z.string().trim().max(180).optional() }).strict();
type ChannelRow = { id: string; kind: "course" | "direct" | "group"; name: string | null; created_at: Date; other_user_id: string | null; other_name: string | null; other_user_type: string | null; last_body: string | null; last_created_at: Date | null; unread_count: number };
type PersonRow = { id: string; display_name: string; user_type: string };
type MessageRow = { id: string; sender_id: string; sender_name: string; sender_type: string; body: string; attachments: unknown[]; created_at: Date };

export const communicationRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/communication/channels", async (request) => request.withDb(async (tx) => {
    return tx.$queryRaw<ChannelRow[]>`with directory as (select d.user_id,d.display_name,d.user_type::text as user_type from public.directory_search(null,200) d)
      select c.id,c.kind::text,c.name,c.created_at,
      other_member.user_id as other_user_id,other_profile.display_name as other_name,other_profile.user_type as other_user_type,
      last_message.body as last_body,last_message.created_at as last_created_at,
      (select count(*)::int from public.messages unread where unread.channel_id=c.id and unread.sender_id<>${request.user.sub}::uuid
        and unread.deleted_at is null and not unread.is_hidden and unread.created_at>coalesce(my_member.last_read_at,my_member.joined_at)) as unread_count
      from public.channel_members my_member
      join public.channels c on c.id=my_member.channel_id and c.tenant_id=my_member.tenant_id
      left join lateral (select cm.user_id from public.channel_members cm where cm.channel_id=c.id and cm.user_id<>${request.user.sub}::uuid order by cm.joined_at limit 1) other_member on c.kind='direct'
      left join directory other_profile on other_profile.user_id=other_member.user_id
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

  api.post("/communication/direct/:userId", { schema: { params: PersonParams } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`select public.start_direct_channel(${request.params.userId}::uuid) as id`;
    if (!rows[0]) throw new ApiError(404, "not_found", "This person cannot be contacted.");
    return rows[0];
  }));

  api.get("/communication/channels/:id/messages", { schema: { params: ChannelParams } }, async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<MessageRow[]>`with directory as (select d.user_id,d.display_name,d.user_type::text as user_type from public.directory_search(null,200) d)
      select m.id,m.sender_id,p.display_name as sender_name,p.user_type as sender_type,
      m.body,m.attachments,m.created_at from public.messages m
      left join directory p on p.user_id=m.sender_id
      where m.channel_id=${request.params.id}::uuid and m.deleted_at is null and not m.is_hidden
      order by m.created_at asc limit 500`;
    await tx.$executeRaw`update public.channel_members set last_read_at=now()
      where channel_id=${request.params.id}::uuid and user_id=${request.user.sub}::uuid`;
    return rows;
  }));

  api.post("/communication/channels/:id/messages", { schema: { params: ChannelParams, body: MessageBody } }, async (request) => request.withDb(async (tx) => {
    const attachments = request.body.contextTag ? [{ kind: "academic_reference", label: request.body.contextTag }] : [];
    const rows = await tx.$queryRaw<MessageRow[]>`insert into public.messages (tenant_id,channel_id,sender_id,body,attachments)
      select u.tenant_id,${request.params.id}::uuid,u.id,${request.body.body},${JSON.stringify(attachments)}::jsonb
      from public.users u where u.id=${request.user.sub}::uuid
      returning id,sender_id,(select d.display_name from public.directory_search(null,200) d where d.user_id=${request.user.sub}::uuid limit 1) as sender_name,
        (select d.user_type::text from public.directory_search(null,200) d where d.user_id=${request.user.sub}::uuid limit 1) as sender_type,body,attachments,created_at`;
    if (!rows[0]) throw new ApiError(403, "forbidden", "You cannot send a message to this channel.");
    return rows[0];
  }));
};
