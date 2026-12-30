import { MemberDetail } from "@/components/admin/member-detail";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <div className="admin-page"><MemberDetail key={id} id={id} /></div>;
}
