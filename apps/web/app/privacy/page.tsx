import type { Metadata } from "next";
import { Contact, LegalPage } from "../../components/legal/LegalPage";

export const metadata: Metadata = { title: "Privacy Policy · Spartacus" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" other={{ href: "/terms", label: "Terms of Service" }}>
      <p>
        This page explains what the Spartacus Discord bot, its dashboard at spartc.us and its stream overlays keep, why, and how to have it removed.
      </p>

      <h2>What we keep</h2>
      <ul>
        <li>
          <strong>Discord IDs and names</strong> of servers, channels, roles and members, so features know where to post and who did what.
        </li>
        <li>
          <strong>Server settings</strong> that staff choose on the dashboard.
        </li>
        <li>
          <strong>Feature data</strong> made by using Spartacus in a server, such as levels and points, application and questionnaire answers,
          tickets and their messages, event sign-ups, warnings and moderation logs.
        </li>
        <li>
          <strong>Messages, only where a feature needs them</strong>, for example to check them against a server&apos;s chat rules, count them for
          levels, or reply in a ticket. Most messages are read and then forgotten, not stored.
        </li>
        <li>
          <strong>Dashboard sign-in:</strong> your Discord ID, username and avatar, through Discord sign-in. We never see your Discord password.
        </li>
        <li>
          <strong>Connected stream accounts</strong> (such as Kick or Twitch), if a server links them, so stream alerts and chat features work.
        </li>
      </ul>

      <h2>How it&apos;s used</h2>
      <p>
        Only to run Spartacus&apos;s features for the server it came from. We don&apos;t sell data, show ads, or share it with anyone except the
        services below.
      </p>

      <h2>Services Spartacus uses</h2>
      <ul>
        <li>
          <strong>Discord</strong>, which Spartacus runs on.
        </li>
        <li>
          <strong>Hosting and database providers</strong> that store the data above.
        </li>
        <li>
          <strong>Anthropic (Claude)</strong>, only for AI features a server turns on. The text those features handle is sent to it to make a
          reply or check a message.
        </li>
        <li>
          <strong>Kick, Twitch and game data sites</strong>, to show stream and game info a server asks for.
        </li>
      </ul>

      <h2>How long it&apos;s kept</h2>
      <p>
        Data stays while the server uses the feature it belongs to. When Spartacus is removed from a server, or staff delete something on the
        dashboard, that data stops being used and is deleted over time.
      </p>

      <h2>Your choices</h2>
      <p>
        To see or delete data about you, ask in <Contact />. Server staff can also delete most data from the dashboard. Leaving a server or removing
        Spartacus stops it from collecting anything new there.
      </p>

      <h2>Children</h2>
      <p>Spartacus is for people old enough to use Discord under Discord&apos;s own rules.</p>

      <h2>Changes</h2>
      <p>If this policy changes, the date at the top changes too.</p>
    </LegalPage>
  );
}
