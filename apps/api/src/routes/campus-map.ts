import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";

type CampusRoom = {
  id: string;
  code: string;
  name: string | null;
  kind: string;
  floor: string | null;
  capacity: number | null;
  accessible: boolean;
};
type CampusFeature = {
  id: string;
  kind: string;
  name: string;
  description: string | null;
  floor: string | null;
  latitude: number | null;
  longitude: number | null;
  accessible: boolean;
};
type CampusBuilding = {
  id: string;
  code: string;
  name: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  rooms: CampusRoom[];
  features: CampusFeature[];
};

export const campusMapRoutes: FastifyPluginAsync = async (app) => {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/campus/map", async (request) => request.withDb(async (tx) => {
    const rows = await tx.$queryRaw<CampusBuilding[]> `
      select b.id,b.code,b.name,b.address,b.latitude,b.longitude,
        coalesce(room_data.rooms,'[]'::jsonb) as rooms,
        coalesce(feature_data.features,'[]'::jsonb) as features
      from public.buildings b
      left join lateral (
        select jsonb_agg(jsonb_build_object(
          'id',r.id,'code',r.code,'name',r.name,'kind',r.room_type::text,
          'floor',r.floor,'capacity',r.capacity,'accessible',r.is_accessible
        ) order by r.floor nulls last,r.code) as rooms
        from public.rooms r
        where r.building_id=b.id and r.tenant_id=b.tenant_id
      ) room_data on true
      left join lateral (
        select jsonb_agg(jsonb_build_object(
          'id',mf.id,'kind',mf.kind::text,'name',mf.name,'description',mf.description,
          'floor',mf.floor,'latitude',mf.latitude,'longitude',mf.longitude,
          'accessible',mf.is_accessible
        ) order by mf.kind,mf.name) as features
        from public.map_features mf
        where mf.tenant_id=b.tenant_id and (mf.building_id=b.id or mf.room_id in (
          select r.id from public.rooms r where r.building_id=b.id and r.tenant_id=b.tenant_id
        ))
      ) feature_data on true
      where b.tenant_id=(select private.tenant_id())
      order by b.name,b.code
    `;
    return { buildings: rows };
  }));
};
