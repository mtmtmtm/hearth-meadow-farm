import type { Metadata } from "next";
import FarmGame from "@/components/FarmGame";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: `Visit a neighbor · ${SITE_NAME}`,
  description: `Drop by a friend's ${SITE_NAME} farm to water crops, pet animals, and leave a guestbook note.`,
  robots: {
    index: false,
    follow: true,
  },
};

export default async function VisitFarmPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <FarmGame initialVisitId={id} />;
}
