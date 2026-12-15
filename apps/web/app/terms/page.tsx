import type { Metadata } from "next";
import { Contact, LegalPage } from "../../components/legal/LegalPage";

export const metadata: Metadata = { title: "Terms of Service · Spartacus" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" other={{ href: "/privacy", label: "Privacy Policy" }}>
      <p>
        These terms cover the Spartacus Discord bot, its dashboard at spartc.us and its stream overlays (together, &quot;Spartacus&quot;). By adding
        Spartacus to a server or using it, you agree to them.
      </p>

      <h2>Using Spartacus</h2>
      <ul>
        <li>You must follow Discord&apos;s Terms of Service and Community Guidelines, and the rules of any platform you connect (such as Kick or Twitch).</li>
        <li>Don&apos;t use Spartacus to spam, harass people, break the law, or get around Discord&apos;s limits.</li>
        <li>Don&apos;t try to break, overload or reverse-engineer Spartacus, or reach data that isn&apos;t yours.</li>
        <li>Server owners and staff are responsible for how they set Spartacus up in their server and for the messages they make it send.</li>
      </ul>

      <h2>The dashboard</h2>
      <p>
        You sign in to the dashboard with Discord. Access can be limited, given or taken away by the owner at any time. Keep your Discord account
        secure, because anyone signed in as you can change your server&apos;s settings.
      </p>

      <h2>AI features</h2>
      <p>
        Some optional features use AI to write replies or check messages. AI can be wrong. Staff should review anything important instead of
        relying on it.
      </p>

      <h2>Changes and availability</h2>
      <p>
        Spartacus is provided as it is, with no promise that it will always be online or free of mistakes. Features may change or be removed. We may
        stop Spartacus from working in a server or for a person who breaks these terms.
      </p>

      <h2>Liability</h2>
      <p>
        As far as the law allows, we aren&apos;t responsible for losses caused by using Spartacus, including lost data, roles or messages, or
        actions it takes because of how a server set it up.
      </p>

      <h2>Updates to these terms</h2>
      <p>If these terms change, the date at the top changes too. Using Spartacus after that means you accept the new terms.</p>

      <h2>Contact</h2>
      <p>
        Questions? Ask in <Contact />.
      </p>
    </LegalPage>
  );
}
