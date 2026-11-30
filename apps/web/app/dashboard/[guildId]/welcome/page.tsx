"use client";

import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { WelcomeSteps } from "../../../../components/welcome/WelcomeSteps";

// Welcome & Leave: one guided setup (see components/welcome/WelcomeSteps.tsx).
export default function WelcomePage({ params }: { params: { guildId: string } }) {
  return (
    <div>
      <ModuleHeader guildId={params.guildId} moduleKey="WELCOME" title="Welcome & Leave" description="Greet new members and say when someone leaves. A few short steps, and everything saves by itself." />
      <WelcomeSteps guildId={params.guildId} />
    </div>
  );
}
