import { PageContainer } from "@/components/page-container";
import { PageHeader } from "@/components/page-header";
import { CreateBountyForm } from "./create-bounty-form";
import { CreatorDetailsGate } from "./creator-details-gate";

export function CreateBountyPage({ fromOnboarding: _fromOnboarding = false }: { fromOnboarding?: boolean }) {
  return (
    <PageContainer>
      <PageHeader
        eyebrow="Create bounty"
        title="Define a challenge"
        description="Draft your challenge, set the reward terms, then fund and activate on Solana Devnet."
      />
      <CreatorDetailsGate>
        <CreateBountyForm />
      </CreatorDetailsGate>
    </PageContainer>
  );
}
