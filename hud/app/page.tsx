import { RacingRoyaleHUD } from '@/components/RacingRoyaleHUD';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string; autostart?: string; overlay?: string }>;
}) {
  const params = await searchParams;
  const initialDemoMode = params.demo === '1' || params.autostart === '1';
  const overlayOnly = params.overlay === '1';
  const embedGame = !initialDemoMode && !overlayOnly;
  return (
    <RacingRoyaleHUD
      initialDemoMode={initialDemoMode}
      embedGame={embedGame}
    />
  );
}
