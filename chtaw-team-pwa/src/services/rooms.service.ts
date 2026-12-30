import { api } from "./api-client";
export type Room = { id: string; name: string };
export const roomsService = {
  list: () => api.request<Room[]>("/admin/rooms"),
  add: (name: string) => api.request<Room>("/admin/rooms", { method: "POST", body: JSON.stringify({ name }) }),
  remove: (id: string) => api.request(`/admin/rooms/${encodeURIComponent(id)}`, { method: "DELETE" }),
};
