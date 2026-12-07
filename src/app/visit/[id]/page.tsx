import FarmGame from "@/components/FarmGame";

export default async function VisitFarmPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <FarmGame initialVisitId={id} />;
}
