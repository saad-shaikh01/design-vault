import { Accept } from "./accept";

export const metadata = { title: "Accept invitation · Client Studio", robots: { index: false, follow: false } };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <Accept token={(await params).token} />;
}
