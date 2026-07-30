export function generateStaticParams() {
  return [{ appId: "placeholder" }];
}

export default function AppDetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
