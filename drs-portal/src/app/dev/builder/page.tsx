import { notFound } from "next/navigation";
import { BuilderPreview } from "./BuilderPreview";

/** Dev-only playground for the gang sheet builder (no Supabase needed). */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <BuilderPreview />;
}
