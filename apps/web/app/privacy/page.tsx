import type { Metadata } from "next";

import { LegalPage, LegalSection } from "~/components/legal/legal-page";

export const metadata: Metadata = {
    title: "Privacy Policy — miniou",
    description: "How miniou collects, uses, and protects your data.",
};

export default function PrivacyPage() {
    return (
        <LegalPage title="Privacy Policy" lastUpdated="December 26, 2026">
            <LegalSection title="Overview">
                <p>
                    miniou (&quot;we&quot;, &quot;us&quot;) operates{" "}
                    <a
                        href="https://miniou.tusharcodes.tech"
                        className="text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground"
                    >
                        miniou.tusharcodes.tech
                    </a>
                    , an AI workspace for Gmail and Google Calendar. This policy describes what
                    information we collect and how we use it.
                </p>
            </LegalSection>

            <LegalSection title="Information we collect">
                <ul className="list-disc space-y-2 pl-5">
                    <li>
                        <strong className="text-foreground">Account data:</strong> name, email address,
                        and password hash when you sign up with email, or profile information from
                        Google when you sign in with Google.
                    </li>
                    <li>
                        <strong className="text-foreground">Google integration data:</strong> when you
                        connect Gmail or Google Calendar, we store OAuth tokens needed to access your
                        mail and calendar on your behalf. We read your messages and contacts found in
                        them, send email you confirm, and view, create, and delete calendar events. We
                        also store copies of mail and calendar data the app has loaded.
                    </li>
                    <li>
                        <strong className="text-foreground">Chat data:</strong> messages and files you
                        send in miniou chat, drafts, and AI responses, stored to provide conversation
                        history.
                    </li>
                    <li>
                        <strong className="text-foreground">Usage data:</strong> basic server logs (IP
                        address, request timestamps) for security and rate limiting.
                    </li>
                </ul>
            </LegalSection>

            <LegalSection title="How we use your information">
                <p>
                    We use your information solely to operate miniou: authenticate you, sync Gmail and
                    Calendar, run AI-assisted actions you request, and keep the service secure. We do not
                    sell your personal information.
                </p>
            </LegalSection>

            <LegalSection title="Google user data and Limited Use">
                <p>
                    miniou&apos;s use and transfer to any other app of information received from Google
                    APIs will adhere to the{" "}
                    <a
                        href="https://developers.google.com/terms/api-services-user-data-policy"
                        className="text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground"
                    >
                        Google API Services User Data Policy
                    </a>
                    , including the Limited Use requirements.
                </p>
                <ul className="mt-2 list-disc space-y-2 pl-5">
                    <li>We use Google user data only to provide the features you see in miniou.</li>
                    <li>We do not sell it, use it for advertising, or use it to train AI models.</li>
                    <li>
                        We do not read it ourselves unless you ask us to, it is needed for security, or
                        the law requires it.
                    </li>
                </ul>
            </LegalSection>

            <LegalSection title="Third-party services">
                <ul className="list-disc space-y-2 pl-5">
                    <li>
                        <strong className="text-foreground">Google:</strong> Gmail and Google Calendar
                        access via OAuth. Google&apos;s privacy policy applies to data held by Google.
                    </li>
                    <li>
                        <strong className="text-foreground">OpenAI:</strong> when you use chat, we send
                        OpenAI your messages, recent conversation history, and attached files. If your
                        request needs them, we also send matching contact names and email addresses from
                        your mail, and details of your calendar events. We do not send the contents of
                        your inbox.
                    </li>
                </ul>
            </LegalSection>

            <LegalSection title="Data retention and deletion">
                <p>
                    We retain account and integration data while your account is active. You can
                    disconnect Gmail and Calendar in Settings, which deletes the saved access tokens and
                    our stored copies of that mail or calendar data. You can also remove miniou in your{" "}
                    <a
                        href="https://myaccount.google.com/permissions"
                        className="text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground"
                    >
                        Google Account permissions
                    </a>
                    . Chat history is kept until you ask us to delete it. To delete your account or request data
                    removal, contact us using the information on this site.
                </p>
            </LegalSection>

            <LegalSection title="Security">
                <p>
                    OAuth tokens and sensitive credentials are encrypted at rest. Access to production
                    systems is restricted. No method of transmission over the Internet is 100% secure;
                    we work to protect your data but cannot guarantee absolute security.
                </p>
            </LegalSection>

            <LegalSection title="Contact">
                <p>
                    For privacy questions, contact the operator of miniou at{" "}
                    <a
                        href="mailto:support@tusharcodes.tech"
                        className="text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground"
                    >
                        support@tusharcodes.tech
                    </a>
                    .
                </p>
            </LegalSection>
        </LegalPage>
    );
}
