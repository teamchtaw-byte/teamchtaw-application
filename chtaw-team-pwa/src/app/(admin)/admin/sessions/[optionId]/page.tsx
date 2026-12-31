import { SessionScreen } from "@/components/admin/session-board";
export default async function Page({ params }: { params: Promise<{ optionId: string }> }) {
  const { optionId } = await params;
  return <SessionScreen key={optionId} optionId={optionId} />;
}
